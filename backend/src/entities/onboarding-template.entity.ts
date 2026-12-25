import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { Department } from './department.entity';
import { TaskCategory } from './onboarding-task.entity';

/**
 * Mẫu Checklist Onboarding dùng chung toàn công ty (`departmentId = null`)
 * hoặc đặc thù theo từng phòng ban (`departmentId = <id>`).
 *
 * Là nguồn khởi tạo duy nhất (Single Source of Truth) cho cả luồng tuyển dụng ATS
 * (`ApplicationsService.hireCandidate`) lẫn luồng tạo/khởi tạo nhân viên (`OnboardingService`).
 */
@Entity('onboarding_templates')
export class OnboardingTemplate {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'department_id', type: 'int', nullable: true })
  departmentId: number | null;

  @ManyToOne(() => Department, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'department_id' })
  department: Department | null;

  @Column({ type: 'varchar', length: 255 })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'enum', enum: TaskCategory, default: TaskCategory.EQUIPMENT })
  category: TaskCategory;

  @Column({ name: 'due_day', type: 'int', default: 7 })
  dueDay: number;

  @Column({ name: 'sort_order', type: 'int', default: 0 })
  sortOrder: number;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
