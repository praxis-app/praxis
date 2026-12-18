export const POLL_ACTION_TYPE = [
  'general',
  'change-settings',
  'change-role',
  'create-role',
  'plan-event',
  'test',
] as const;

export const isAvailableProposalAction = (
  action: (typeof POLL_ACTION_TYPE)[number],
) => action !== 'create-role';

export const ROLE_ATTRIBUTE_CHANGE_TYPE = ['add', 'remove'] as const;
