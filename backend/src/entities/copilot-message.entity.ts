import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { User } from './user.entity';

export enum CopilotMessageRole {
  USER = 'user',
  ASSISTANT = 'assistant',
}

/**
 * Lưu lịch sử hội thoại AI Copilot theo từng nhân viên (`userId`)
 * để giữ nguyên lịch sử khi F5 và cung cấp ngữ cảnh đa lượt cho Gemini.
 */
@Entity('copilot_messages')
@Index(['userId', 'createdAt'])
export class CopilotMessage {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'user_id', type: 'int' })
  userId: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  @Column({
    type: 'enum',
    enum: CopilotMessageRole,
    default: CopilotMessageRole.USER,
  })
  role: CopilotMessageRole;

  @Column({ type: 'text' })
  content: string;

  @Column({ name: 'source_documents', type: 'json', nullable: true })
  sourceDocuments: string[] | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
