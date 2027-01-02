import {
  NAME_MAX_LENGTH,
  NAME_MIN_LENGTH,
  VALID_NAME_REGEX,
} from '@/constants/user.constants';
import { t } from '@/lib/shared.utils';
import * as zod from 'zod';

export const nameSchema = zod
  .string()
  .min(NAME_MIN_LENGTH, {
    message: t('users.errors.shortName'),
  })
  .max(NAME_MAX_LENGTH, {
    message: t('users.errors.longName'),
  })
  .regex(VALID_NAME_REGEX, {
    message: t('users.errors.invalidName'),
  });
