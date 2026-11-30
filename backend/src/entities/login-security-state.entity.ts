import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

export type LoginSecurityScopeType = 'CLIENT_EMAIL' | 'IP_HARD' | 'IP_MANUAL';

@Entity('login_security_states')
@Index('idx_login_security_ip_scope', ['ip', 'scopeType'])
export class LoginSecurityState {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'scope_type', type: 'varchar', length: 32 })
  scopeType: LoginSecurityScopeType;

  @Column({ name: 'scope_key', type: 'varchar', length: 255, unique: true })
  scopeKey: string;

  @Column({ name: 'ip', type: 'varchar', length: 64 })
  ip: string;

  @Column({ name: 'device_id', type: 'varchar', length: 128, nullable: true })
  deviceId: string | null;

  @Column({ name: 'email', type: 'varchar', length: 180, nullable: true })
  email: string | null;

  @Column({ name: 'failed_attempts', type: 'int', default: 0 })
  failedAttempts: number;

  @Column({ name: 'window_started_at', type: 'datetime', nullable: true })
  windowStartedAt: Date | null;

  @Column({ name: 'locked_until', type: 'datetime', nullable: true })
  lockedUntil: Date | null;

  @Column({ name: 'reason', type: 'varchar', length: 255, nullable: true })
  reason: string | null;

  @Column({ name: 'incident_id', type: 'varchar', length: 100, nullable: true })
  incidentId: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
