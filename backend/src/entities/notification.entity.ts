import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

export type NotificationType = 'INTERVIEW' | 'TRAINING' | 'BURNOUT' | 'KPI' | 'SYSTEM';

@Entity('notifications')
@Index('idx_notifications_user_read', ['userId', 'isRead'])
@Index('uq_notifications_user_ref', ['userId', 'referenceKey'], { unique: true })
export class Notification {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'user_id', type: 'int' })
  userId: number;

  @Column({ type: 'varchar', length: 32, default: 'SYSTEM' })
  type: NotificationType;

  @Column({ type: 'varchar', length: 180 })
  title: string;

  @Column({ type: 'varchar', length: 500 })
  message: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  link: string | null;

  @Column({ name: 'reference_key', type: 'varchar', length: 120, nullable: true })
  referenceKey: string | null;

  @Column({ name: 'is_read', type: 'boolean', default: false })
  isRead: boolean;

  @Column({ name: 'read_at', type: 'datetime', nullable: true })
  readAt: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
