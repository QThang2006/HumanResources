import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class ChangePasswordDto {
  @IsString({ message: 'Mật khẩu hiện tại phải là chuỗi ký tự.' })
  @IsNotEmpty({ message: 'Vui lòng nhập mật khẩu hiện tại.' })
  currentPassword: string;

  @IsString({ message: 'Mật khẩu mới phải là chuỗi ký tự.' })
  @MinLength(8, { message: 'Mật khẩu mới phải có tối thiểu 8 ký tự.' })
  @MaxLength(128, { message: 'Mật khẩu mới tối đa 128 ký tự.' })
  newPassword: string;
}

export class ForgotPasswordDto {
  @IsEmail({}, { message: 'Định dạng email không hợp lệ.' })
  @IsNotEmpty({ message: 'Vui lòng nhập địa chỉ email.' })
  email: string;
}

export class ResetPasswordDto {
  @IsString({ message: 'Mã đặt lại mật khẩu không hợp lệ.' })
  @IsNotEmpty({ message: 'Thiếu mã đặt lại mật khẩu.' })
  token: string;

  @IsString({ message: 'Mật khẩu mới phải là chuỗi ký tự.' })
  @MinLength(8, { message: 'Mật khẩu mới phải có tối thiểu 8 ký tự.' })
  @MaxLength(128, { message: 'Mật khẩu mới tối đa 128 ký tự.' })
  newPassword: string;
}

export class AdminResetPasswordDto {
  @IsOptional()
  @IsIn(['TEMP_PASSWORD', 'RESET_LINK'], {
    message: 'Chế độ đặt lại phải là TEMP_PASSWORD hoặc RESET_LINK.',
  })
  mode?: 'TEMP_PASSWORD' | 'RESET_LINK';

  @IsOptional()
  @IsString({ message: 'Mật khẩu mới phải là chuỗi ký tự.' })
  @MinLength(8, { message: 'Mật khẩu mới phải có tối thiểu 8 ký tự.' })
  @MaxLength(128, { message: 'Mật khẩu mới tối đa 128 ký tự.' })
  newPassword?: string;
}
