import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { UserSettingsSections } from '@/constants/shared.constants';
import { useInstallPrompt } from '@/hooks/use-install-prompt';
import { useIsDesktop } from '@/hooks/use-is-desktop';
import { getUserSettingsPath } from '@/lib/user-settings.utils';
import { useTranslation } from 'react-i18next';
import { MdInstallDesktop, MdInstallMobile } from 'react-icons/md';
import { useNavigate } from 'react-router-dom';

interface Props {
  canOpenSettings: boolean;
  onNavigate?: () => void;
}

export const InstallAppMenuItem = ({ canOpenSettings, onNavigate }: Props) => {
  const { canPromptInstall, showIosHint, promptInstall } = useInstallPrompt();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const isDesktop = useIsDesktop();

  if (!canPromptInstall && !(showIosHint && canOpenSettings)) {
    return null;
  }

  const handleClick = () => {
    if (canPromptInstall) {
      void promptInstall();
      return;
    }
    navigate(getUserSettingsPath(UserSettingsSections.App));
    onNavigate?.();
  };

  const Icon = isDesktop ? MdInstallDesktop : MdInstallMobile;

  return (
    <DropdownMenuItem className="text-md" onClick={handleClick}>
      <Icon className="text-foreground size-5" />
      {t('settings.names.installApp')}
    </DropdownMenuItem>
  );
};
