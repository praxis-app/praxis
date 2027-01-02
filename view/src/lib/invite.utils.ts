import { NavigationPaths } from '@/constants/shared.constants';
import copy from 'copy-to-clipboard';

export const copyInviteLink = async (token: string) => {
  const inviteLink = `${window.location.origin}/i/${token}`;
  copy(inviteLink);
};

/** A pending invite is accepted on its own page after logging in */
export const getPostLoginPath = (inviteToken: string | null) =>
  inviteToken ? `/i/${inviteToken}/join` : NavigationPaths.Root;
