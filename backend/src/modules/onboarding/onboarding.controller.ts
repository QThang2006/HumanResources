import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  UseGuards,
  ParseIntPipe,
  Query,
} from '@nestjs/common';
import { OnboardingService } from './onboarding.service';
import { OnboardingTemplateService } from './onboarding-template.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserRole } from '../../entities/user.entity';
import { CheckInMoodDto } from './dto/check-in-mood.dto';
import { ResolveMoodDto } from './dto/resolve-mood.dto';
import { ChatCopilotDto } from './dto/chat-copilot.dto';
import {
  CreateOnboardingTaskDto,
  UpdateOnboardingTaskDto,
  CreateOnboardingTemplateDto,
  UpdateOnboardingTemplateDto,
} from './dto/onboarding-task.dto';

@Controller('onboarding')
export class OnboardingController {
  constructor(
    private readonly onboardingService: OnboardingService,
    private readonly onboardingTemplateService: OnboardingTemplateService,
  ) {}

  // Lấy checklist nhiệm vụ onboarding
  @UseGuards(JwtAuthGuard)
  @Get('tasks')
  async getTasks(@CurrentUser('id') userId: number) {
    return this.onboardingService.getTasks(userId);
  }

  // Tích / bỏ tích nhiệm vụ
  @UseGuards(JwtAuthGuard)
  @Patch('tasks/:id/toggle')
  async toggleTask(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser('id') userId: number,
    @CurrentUser('role') userRole: UserRole,
  ) {
    return this.onboardingService.toggleTask(id, userId, userRole);
  }

  // HR / Manager / SuperAdmin thêm nhiệm vụ thử việc riêng cho nhân viên
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.MANAGER, UserRole.HR, UserRole.SUPERADMIN)
  @Post('tasks')
  async createTaskForEmployee(
    @Body() dto: CreateOnboardingTaskDto,
    @CurrentUser('id') userId: number,
    @CurrentUser('role') userRole: UserRole,
  ) {
    return this.onboardingService.createTaskForEmployee(dto, userId, userRole);
  }

  // HR / Manager / SuperAdmin chỉnh sửa nhiệm vụ thử việc của nhân viên
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.MANAGER, UserRole.HR, UserRole.SUPERADMIN)
  @Patch('tasks/:id')
  async updateTaskForEmployee(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateOnboardingTaskDto,
    @CurrentUser('id') userId: number,
    @CurrentUser('role') userRole: UserRole,
  ) {
    return this.onboardingService.updateTaskForEmployee(id, dto, userId, userRole);
  }

  // HR / Manager / SuperAdmin xóa nhiệm vụ thử việc của nhân viên
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.MANAGER, UserRole.HR, UserRole.SUPERADMIN)
  @Delete('tasks/:id')
  async deleteTaskForEmployee(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser('id') userId: number,
    @CurrentUser('role') userRole: UserRole,
  ) {
    return this.onboardingService.deleteTaskForEmployee(id, userId, userRole);
  }

  // Lấy danh sách mẫu Checklist Onboarding (chung toàn công ty + đặc thù phòng ban)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.MANAGER, UserRole.HR, UserRole.SUPERADMIN)
  @Get('templates')
  async listTemplates(
    @CurrentUser('id') userId: number,
    @CurrentUser('role') userRole: UserRole,
    @Query('departmentId') departmentId?: string,
  ) {
    const parsedDeptId = departmentId ? parseInt(departmentId, 10) : undefined;
    return this.onboardingTemplateService.listTemplates(
      userId,
      userRole,
      parsedDeptId && !Number.isNaN(parsedDeptId) ? parsedDeptId : undefined,
    );
  }

  // Thêm mẫu Checklist Onboarding (chung hoặc theo phòng ban)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.MANAGER, UserRole.HR, UserRole.SUPERADMIN)
  @Post('templates')
  async createTemplate(
    @Body() dto: CreateOnboardingTemplateDto,
    @CurrentUser('id') userId: number,
    @CurrentUser('role') userRole: UserRole,
  ) {
    return this.onboardingTemplateService.createTemplate(dto, userId, userRole);
  }

  // Cập nhật mẫu Checklist Onboarding
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.MANAGER, UserRole.HR, UserRole.SUPERADMIN)
  @Patch('templates/:id')
  async updateTemplate(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateOnboardingTemplateDto,
    @CurrentUser('id') userId: number,
    @CurrentUser('role') userRole: UserRole,
  ) {
    return this.onboardingTemplateService.updateTemplate(id, dto, userId, userRole);
  }

  // Xóa mẫu Checklist Onboarding
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.MANAGER, UserRole.HR, UserRole.SUPERADMIN)
  @Delete('templates/:id')
  async deleteTemplate(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser('id') userId: number,
    @CurrentUser('role') userRole: UserRole,
  ) {
    return this.onboardingTemplateService.deleteTemplate(id, userId, userRole);
  }

  // Kiểm tra đã check-in cảm xúc hôm nay chưa (Frontend dùng để hiện trạng thái)
  @UseGuards(JwtAuthGuard)
  @Get('mood/today')
  async getTodayMood(@CurrentUser('id') userId: number) {
    return this.onboardingService.getTodayMood(userId);
  }

  // Lịch sử cảm xúc 7 ngày gần nhất (Frontend hiển thị mood dots)
  @UseGuards(JwtAuthGuard)
  @Get('mood/history')
  async getMoodHistory(@CurrentUser('id') userId: number) {
    return this.onboardingService.getMoodHistory(userId);
  }

  // Check-in cảm xúc nhân viên hàng ngày (Engagement Agent)
  @UseGuards(JwtAuthGuard)
  @Post('mood')
  async checkInMood(
    @CurrentUser('id') userId: number,
    @Body() dto: CheckInMoodDto,
  ) {
    return this.onboardingService.recordMood(userId, dto.mood, dto.feedbackText);
  }

  // Dashboard Team Mood (Manager, HR, SuperAdmin giám sát mood theo từng phòng ban)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.MANAGER, UserRole.HR, UserRole.SUPERADMIN)
  @Get('team-mood')
  async getTeamMood(
    @CurrentUser('id') userId: number,
    @CurrentUser('role') userRole: UserRole,
    @Query('departmentId') departmentId?: string,
  ) {
    const parsedDeptId = departmentId ? parseInt(departmentId, 10) : undefined;
    return this.onboardingService.getTeamMood(
      userId,
      userRole,
      isNaN(parsedDeptId as any) ? undefined : parsedDeptId,
    );
  }

  // Dashboard Giám sát Onboarding thử việc đội ngũ theo từng phòng ban (Manager, HR, SuperAdmin)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.MANAGER, UserRole.HR, UserRole.SUPERADMIN)
  @Get('team-onboarding')
  async getTeamOnboarding(
    @CurrentUser('id') userId: number,
    @CurrentUser('role') userRole: UserRole,
    @Query('departmentId') departmentId?: string,
  ) {
    const parsedDeptId = departmentId ? parseInt(departmentId, 10) : undefined;
    return this.onboardingService.getTeamOnboarding(
      userId,
      userRole,
      isNaN(parsedDeptId as any) ? undefined : parsedDeptId,
    );
  }

  // Danh sách cảnh báo kiệt sức Burnout (HR & SUPERADMIN)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.HR, UserRole.SUPERADMIN)
  @Get('burnout-alerts')
  async getBurnoutAlerts() {
    return this.onboardingService.getBurnoutAlerts();
  }

  // Trưởng phòng / HR / SuperAdmin can thiệp xử lý cảnh báo kiệt sức (1-1 Review)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.MANAGER, UserRole.HR, UserRole.SUPERADMIN)
  @Patch('mood/:id/resolve')
  async resolveMoodAlert(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser('id') userId: number,
    @CurrentUser('role') userRole: UserRole,
    @Body() dto: ResolveMoodDto,
  ) {
    return this.onboardingService.resolveBurnout(id, userId, dto.note, userRole);
  }

  // Lấy danh sách khóa học đào tạo (L&D) được gán cho nhân viên
  @UseGuards(JwtAuthGuard)
  @Get('trainings')
  async getTrainings(@CurrentUser('id') userId: number) {
    return this.onboardingService.getTrainings(userId);
  }

  // Cập nhật tiến độ học tập khóa đào tạo
  @UseGuards(JwtAuthGuard)
  @Patch('trainings/:id/progress')
  async updateTrainingProgress(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser('id') userId: number,
    @Body('progressPercent', ParseIntPipe) progressPercent: number,
  ) {
    return this.onboardingService.updateTrainingProgress(id, userId, progressPercent);
  }

  // Lấy lịch sử hội thoại AI Copilot đã lưu của nhân viên đang đăng nhập
  @UseGuards(JwtAuthGuard)
  @Get('chat/history')
  async getCopilotHistory(@CurrentUser('id') userId: number) {
    return this.onboardingService.getCopilotHistory(userId);
  }

  // Xóa lịch sử hội thoại AI Copilot để bắt đầu "Cuộc trò chuyện mới"
  @UseGuards(JwtAuthGuard)
  @Delete('chat/history')
  async clearCopilotHistory(@CurrentUser('id') userId: number) {
    return this.onboardingService.clearCopilotHistory(userId);
  }

  // Trợ lý Sổ tay Onboarding 24/7 (RAG Chatbot đa lượt & lưu lịch sử)
  @UseGuards(JwtAuthGuard)
  @Post('chat')
  async chatWithCopilot(
    @CurrentUser('id') userId: number,
    @Body() dto: ChatCopilotDto,
  ) {
    return this.onboardingService.chatWithCopilot(userId, dto.message);
  }

  // Seed dữ liệu mẫu onboarding tasks cho user đang đăng nhập (chỉ dành cho SUPERADMIN)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPERADMIN)
  @Post('seed-tasks')
  async seedTasks(@CurrentUser('id') userId: number) {
    return this.onboardingService.seedOnboardingTasks(userId);
  }
}
