import { IsIn, IsMongoId } from 'class-validator';
import { UserRole } from '../auth/schemas/user.schema';

export class UpdateRoleDto {
  @IsIn(['employee', 'manager', 'finance', 'admin'])
  role!: UserRole;
}

export class AssignManagerDto {
  @IsMongoId()
  managerId!: string;
}
