import {
    Injectable,
    NotFoundException,
    BadRequestException,
    ConflictException,
    Optional,
    ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, IsNull, QueryFailedError, Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { User, UserRole } from '../../entities/user.entity';
import { Department } from '../../entities/department.entity';
import { PasswordResetToken } from '../../entities/password-reset-token.entity';
import {
  buildPasswordResetUrl,
  generateRawResetToken,
  generateTemporaryPassword,
  hashResetToken,
  PASSWORD_RESET_TTL_MS,
  sendPasswordResetEmail,
} from '../auth/password-mail';
import { validateUserAccountUpdate } from './user-account-update';
@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private userRepository: Repository<User>,
    @InjectRepository(Department)
    private deptRepository: Repository<Department>,
    @Optional()
    @InjectRepository(PasswordResetToken)
    private passwordResetTokenRepository?: Repository<PasswordResetToken>,
  ) {}

  async findAll() {
    return this.userRepository.find({
      relations: ['department'],
      order: { id: 'ASC' },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        jobTitle: true,
        departmentId: true,
        managerId: true,
        role: true,
        isActive: true,
        joinedDate: true,
        createdAt: true,
      },
    });
  }

  async findById(id: number) {
    const user = await this.userRepository.findOne({
      where: { id },
      relations: ['department'],
    });
    if (!user) {
      throw new NotFoundException(`Không tìm thấy nhân sự có ID #${id}`);
    }
    return user;
  }
    async getDepartments() {
        const departments = await this.deptRepository.find({
            order: {
                name: 'ASC',
            },
        });

        return departments.map(department => ({
            id: department.id,
            name: department.name,
            code: department.code,
            managerId: department.managerId ?? null,
            description: department.description,
        }));
    }
    async createDepartment(data: {
        name: string;
        code: string;
        description?: string;
    }) {
        const name = data.name.trim();
        const code = data.code.trim().toUpperCase();

        if (!name || !code) {
            throw new BadRequestException(
                'Tên phòng ban và mã phòng ban không được để trống.',
            );
        }

        const existing = await this.deptRepository.findOne({
            where: [
                { name },
                { code },
            ],
        });

        if (existing) {
            throw new ConflictException(
                'Tên hoặc mã phòng ban đã tồn tại.',
            );
        }

        const department = this.deptRepository.create({
            name,
            code,
            description: data.description?.trim() || undefined,
        });

        const saved = await this.deptRepository.save(department);

        return {
            success: true,
            message: `Đã tạo phòng ban "${saved.name}".`,
            department: saved,
        };
    }
    async createUser(data: {
        fullName: string;
        email: string;
        password: string;
        phone?: string;
        jobTitle?: string;
        departmentId?: number;
        managerId?: number | null;
        role: UserRole;
    }) {
        if (data.role === UserRole.SUPERADMIN) {
            throw new BadRequestException('Hệ thống chỉ có một Super Admin. Không thể tạo thêm tài khoản có vai trò này.');
        }
        const fullName = data.fullName.trim();
        const email = data.email.trim().toLowerCase();
        const password = data.password;

        if (!fullName || !email || !password.trim()) {
            throw new BadRequestException(
                'Họ tên, email và mật khẩu không được để trống.',
            );
        }

        if (!email.includes('@')) {
            throw new BadRequestException(
                'Email không hợp lệ.',
            );
        }

        if (password.length < 6) {
            throw new BadRequestException(
                'Mật khẩu phải có ít nhất 6 ký tự.',
            );
        }

        const validRoles = Object.values(UserRole);

        if (!validRoles.includes(data.role)) {
            throw new BadRequestException(
                'Vai trò người dùng không hợp lệ.',
            );
        }

        if (
            data.role === UserRole.EMPLOYEE &&
            (!data.departmentId || !data.jobTitle?.trim())
        ) {
            throw new BadRequestException(
                'Nhân viên cần có đầy đủ phòng ban và chức danh để phục vụ phân tích năng lực.',
            );
        }

        const existingUser = await this.userRepository.findOne({
            where: { email },
        });

        if (existingUser) {
            throw new ConflictException(
                'Email này đã được sử dụng.',
            );
        }

        if (data.departmentId !== undefined && (!Number.isSafeInteger(data.departmentId) || data.departmentId < 1)) {
            throw new BadRequestException('Mã phòng ban không hợp lệ.');
        }
        this.validateManagerId(data);
        const passwordHash = await bcrypt.hash(password, 10);
        let createdUser: User;
        try {
            createdUser = await this.userTransaction(async manager => {
                const users = manager.getRepository(User);
                const department = data.departmentId === undefined ? null : await this.departmentForUpdate(manager, data.departmentId);
                const managerId = await this.resolveManager(manager, data, department);
                const saved = await users.save(users.create({
                    fullName, email, passwordHash,
                    phone: data.phone?.trim() || undefined,
                    jobTitle: data.jobTitle?.trim() || undefined,
                    departmentId: department?.id ?? null,
                    managerId, role: data.role, isActive: true,
                }));
                return users.findOne({ where: { id: saved.id }, relations: ['department'] });
            });
        } catch (error) {
            if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === 'ER_DUP_ENTRY') {
                throw new ConflictException('Email này đã được sử dụng.');
            }
            throw error;
        }
        return {
            success: true,
            message: `Đã tạo người dùng "${createdUser.fullName}" thành công.`,
            user: this.accountView(createdUser, true),
        };
    }

    async updateUser(
        userId: number,
        data: {
            departmentId?: number;
            managerId?: number | null;
            jobTitle?: string;
            role?: UserRole;
            isActive?: boolean;
        },
        currentUserId?: number,
    ) {
        validateUserAccountUpdate(data);
        const updatedUser = await this.userTransaction(async manager => {
            const users = manager.getRepository(User);
            const user = await users.findOne({ where: { id: userId }, lock: { mode: 'pessimistic_write' } });
            if (!user) throw new NotFoundException(`Không tìm thấy nhân sự có ID #${userId}`);
            if (userId === currentUserId && ((data.role !== undefined && data.role !== user.role) || (data.isActive !== undefined && data.isActive !== user.isActive))) {
                throw new BadRequestException('Không thể tự đổi quyền hoặc trạng thái tài khoản đang đăng nhập.');
            }
            if (data.role === UserRole.SUPERADMIN && user.id !== 1) {
                throw new BadRequestException('Hệ thống chỉ có một Super Admin. Không thể cấp vai trò này cho tài khoản khác.');
            }
            if (user.id === 1 && data.role !== undefined && data.role !== UserRole.SUPERADMIN) {
                throw new BadRequestException('Không thể thay đổi vai trò của tài khoản Quản trị viên gốc.');
            }
            if (user.id === 1 && data.isActive === false) {
                throw new BadRequestException('Không thể khóa tài khoản Quản trị viên gốc.');
            }
            const departmentChanged = data.departmentId !== undefined && data.departmentId !== user.departmentId;
            let department: Department | null = null;
            if (data.departmentId !== undefined) {
                department = await this.departmentForUpdate(manager, data.departmentId);
                user.departmentId = department.id;
                // Load only the scalar user under lock; no stale department relation may override its FK.
            }
            if (Object.prototype.hasOwnProperty.call(data, 'managerId') || departmentChanged) {
                user.managerId = await this.resolveManager(manager, data, department, user.id);
            }
            const rank = { SUPERADMIN: 0, HR: 1, MANAGER: 2, EMPLOYEE: 3 };
            const demoted = data.role !== undefined && rank[data.role] > rank[user.role];
            if (data.isActive === false || demoted) {
                await manager.getRepository(Department).update({ managerId: user.id }, { managerId: null });
            }
            if (data.jobTitle !== undefined) user.jobTitle = data.jobTitle.trim();
            if (data.role !== undefined) user.role = data.role;
            if (data.isActive !== undefined) user.isActive = data.isActive;
            await users.save(user);
            return users.findOne({ where: { id: user.id }, relations: ['department'] });
        });
        return {
            success: true,
            message: `Đã cập nhật nhân sự "${updatedUser.fullName}" thành công.`,
            user: this.accountView(updatedUser),
        };
    }

    private validateManagerId(data: { managerId?: number | null }) {
        if (Object.prototype.hasOwnProperty.call(data, 'managerId') && data.managerId !== null &&
            (!Number.isSafeInteger(data.managerId) || data.managerId < 1)) {
            throw new BadRequestException('Mã quản lý trực tiếp không hợp lệ.');
        }
    }

    private async departmentForUpdate(manager: EntityManager, id: number) {
        const department = await manager.getRepository(Department).findOne({
            where: { id }, lock: { mode: 'pessimistic_read' },
        });
        if (!department) throw new NotFoundException('Không tìm thấy phòng ban.');
        return department;
    }

    private async resolveManager(manager: EntityManager, data: { managerId?: number | null }, department: Department | null, userId?: number) {
        const explicit = Object.prototype.hasOwnProperty.call(data, 'managerId');
        const managerId = explicit ? data.managerId : department?.managerId;
        if (managerId == null) return null;
        if (managerId === userId) {
            if (explicit) throw new BadRequestException('Không thể chọn chính mình làm quản lý trực tiếp.');
            return null;
        }
        const candidate = await manager.getRepository(User).findOne({
            where: { id: managerId }, lock: { mode: 'pessimistic_read' },
        });
        // HR can lead a department in the existing group implementation; preserve that contract.
        if (!candidate || !candidate.isActive || ![UserRole.MANAGER, UserRole.HR].includes(candidate.role)) {
            if (!explicit) return null;
            throw new BadRequestException('Quản lý trực tiếp phải là Manager hoặc HR đang hoạt động.');
        }
        return candidate.id;
    }

    private accountView(user: User, nestedDepartment = false) {
        return {
            id: user.id, fullName: user.fullName, email: user.email,
            phone: user.phone, jobTitle: user.jobTitle,
            departmentId: user.departmentId, managerId: user.managerId ?? null,
            department: nestedDepartment
                ? (user.department ? { id: user.department.id, name: user.department.name, description: user.department.description } : undefined)
                : user.department?.name ?? null,
            role: user.role, isActive: user.isActive,
        };
    }

    private async userTransaction<T>(action: (manager: EntityManager) => Promise<T>): Promise<T> {
        // Other modules appoint department heads while holding department locks first.
        // Retry only a fully rolled-back deadlock, never an arbitrary failed write.
        for (let attempt = 0; ; attempt++) {
            try { return await this.userRepository.manager.transaction(action); }
            catch (error) {
                const code = error instanceof QueryFailedError ? (error.driverError as { code?: string }).code : undefined;
                if (code !== 'ER_LOCK_DEADLOCK' || attempt >= 2) throw error;
            }
        }
    }

    async deleteUser(userId: number, currentUserId: number) {
        if (userId === currentUserId) throw new BadRequestException('Bạn không thể tự xóa tài khoản đang đăng nhập.');
        if (userId === 1) throw new BadRequestException('Không thể xóa tài khoản Quản trị viên gốc.');
        try {
            return await this.userRepository.manager.transaction(async manager => {
                const repository = manager.getRepository(User);
                const user = await repository.findOne({ where: { id: userId }, lock: { mode: 'pessimistic_write' } });
                if (!user) throw new NotFoundException('Không tìm thấy tài khoản.');
                if (user.isActive) throw new BadRequestException('Hãy vô hiệu hóa tài khoản trước khi xóa vĩnh viễn.');
                // Check every mapped FK, including CASCADE and SET NULL, before deleting.
                // The user lock also serializes FK-backed writes referencing this account.
                for (const metadata of manager.connection.entityMetadatas) {
                    for (const foreignKey of metadata.foreignKeys.filter(key => key.referencedEntityMetadata.target === User)) {
                        const query = manager.getRepository(metadata.target).createQueryBuilder('related');
                        foreignKey.columns.forEach((column, index) => {
                            const referenced = foreignKey.referencedColumns[index].getEntityValue(user);
                            query.andWhere(`related.${column.propertyPath} = :reference${index}`, { [`reference${index}`]: referenced });
                        });
                        if (await query.getExists()) throw new ConflictException('Không thể xóa tài khoản vì còn dữ liệu liên quan. Hãy giữ tài khoản ở trạng thái vô hiệu hóa để bảo toàn lịch sử.');
                    }
                }
                await repository.remove(user);
                return { success: true, message: `Đã xóa vĩnh viễn người dùng "${user.fullName}".` };
            });
        } catch (error) {
            if (error instanceof QueryFailedError && error.driverError?.code === 'ER_ROW_IS_REFERENCED_2') {
                throw new ConflictException('Không thể xóa tài khoản vì còn dữ liệu liên quan. Hãy giữ tài khoản ở trạng thái vô hiệu hóa.');
            }
            throw error;
        }
    }
  // Đây chính là hàm SuperAdmin thay đổi Role của nhân sự
  async updateRole(userId: number, newRole: UserRole, currentUserId?: number) {
    return this.updateUser(userId, { role: newRole }, currentUserId);
  }

  // Seed mẫu dữ liệu demo ban đầu
  async seedInitialData() {
    const count = await this.userRepository.count();
    if (count > 0) {
      return { message: 'Dữ liệu người dùng đã tồn tại, không cần seed lại.' };
    }

    // 1. Tạo phòng ban
    let techDept = await this.deptRepository.findOne({ where: { name: 'Kỹ Thuật & AI' } });
    if (!techDept) {
      techDept = await this.deptRepository.save(
          this.deptRepository.create({
              code: 'TECH',
              name: 'Kỹ Thuật & AI',
              description: 'Phát triển sản phẩm và ứng dụng AI',
          })
      );
    }

    let hrDept = await this.deptRepository.findOne({ where: { name: 'Nhân Sự & Đào Tạo' } });
    if (!hrDept) {
      hrDept = await this.deptRepository.save(
          this.deptRepository.create({
              code: 'HR',
              name: 'Nhân Sự & Đào Tạo',
              description: 'Quản trị nhân tài và văn hóa',
          })      
      );
    }

    // 2. Hash mật khẩu mặc định "admin123"
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash('admin123', salt);

    // Tạo SuperAdmin & HR
    await this.userRepository.save(
      this.userRepository.create({
        fullName: 'Nguyễn Văn Quản Trị',
        email: 'superadmin@company.com',
        passwordHash,
        role: UserRole.SUPERADMIN,
        jobTitle: 'Hệ Thống Trưởng',
        departmentId: techDept.id,
        phone: '0901111222',
      }),
    );

    await this.userRepository.save(
      this.userRepository.create({
        fullName: 'Lê Thị Thu Thảo',
        email: 'hr@company.com',
        passwordHash,
        role: UserRole.HR,
        jobTitle: 'Trưởng Nhóm Tuyển Dụng',
        departmentId: hrDept.id,
        phone: '0903333444',
      }),
    );

    // Tạo Trưởng phòng Kỹ thuật
    const savedManager = await this.userRepository.save(
      this.userRepository.create({
        fullName: 'Trần Văn Minh',
        email: 'manager@company.com',
        passwordHash,
        role: UserRole.MANAGER,
        jobTitle: 'Trưởng Phòng Kỹ Thuật',
        departmentId: techDept.id,
        phone: '0905555666',
      }),
    );

    // Lỗ hổng 5 (Cách B): Nhân viên mới có managerId trỏ thẳng tới Trưởng phòng Kỹ thuật
    await this.userRepository.save(
      this.userRepository.create({
        fullName: 'Phạm Hồng Quân',
        email: 'employee@company.com',
        passwordHash,
        role: UserRole.EMPLOYEE,
        jobTitle: 'Kỹ Sư Phần Mềm Mới',
        departmentId: techDept.id,
        managerId: savedManager.id,
        phone: '0907777888',
      }),
    );

    return { success: true, message: 'Đã khởi tạo thành công 4 tài khoản Demo chuẩn 4 Roles có phân cấp Quản lý trực tiếp.' };
  }

  async adminResetPassword(
    targetUserId: number,
    options?: { mode?: 'TEMP_PASSWORD' | 'RESET_LINK'; newPassword?: string },
  ) {
    const user = await this.userRepository.findOne({ where: { id: targetUserId } });
    if (!user) {
      throw new NotFoundException(`Không tìm thấy nhân sự có ID #${targetUserId}`);
    }

    const mode = options?.mode || 'TEMP_PASSWORD';

    if (mode === 'RESET_LINK') {
      if (!this.passwordResetTokenRepository) {
        throw new ServiceUnavailableException('Dịch vụ tạo liên kết đặt lại mật khẩu chưa sẵn sàng.');
      }

      const now = new Date();
      if (typeof this.passwordResetTokenRepository.update === 'function') {
        await this.passwordResetTokenRepository.update(
          { userId: user.id, usedAt: IsNull() },
          { usedAt: now },
        );
      }

      const rawToken = generateRawResetToken();
      const tokenHash = hashResetToken(rawToken);
      const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TTL_MS);

      const entity = this.passwordResetTokenRepository.create({
        userId: user.id,
        tokenHash,
        expiresAt,
        usedAt: null,
      });
      await this.passwordResetTokenRepository.save(entity);

      const resetUrl = buildPasswordResetUrl(rawToken);
      const mailResult = await sendPasswordResetEmail({
        toEmail: user.email,
        fullName: user.fullName,
        resetUrl,
        initiatedByAdmin: true,
      });

      return {
        success: true,
        mode: 'RESET_LINK',
        userId: user.id,
        email: user.email,
        resetUrl,
        expiresAt: expiresAt.toISOString(),
        emailSent: mailResult.sent,
        message: mailResult.sent
          ? `Đã gửi liên kết đặt lại mật khẩu (hiệu lực 15 phút) tới ${user.email}.`
          : `Đã tạo liên kết đặt lại mật khẩu (hiệu lực 15 phút) cho ${user.email}. Bạn có thể copy liên kết bên dưới gửi cho nhân viên.`,
      };
    }

    const tempPassword = options?.newPassword?.trim() || generateTemporaryPassword();
    if (tempPassword.length < 8) {
      throw new BadRequestException('Mật khẩu mới phải có tối thiểu 8 ký tự.');
    }

    user.passwordHash = await bcrypt.hash(tempPassword, 10);
    await this.userRepository.save(user);

    return {
      success: true,
      mode: 'TEMP_PASSWORD',
      userId: user.id,
      email: user.email,
      temporaryPassword: tempPassword,
      message: `Đã đặt lại mật khẩu cho tài khoản ${user.email}.`,
    };
  }
}
