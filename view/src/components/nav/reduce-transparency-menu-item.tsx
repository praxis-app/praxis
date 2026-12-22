import { DropdownMenuCheckboxItem } from '@/components/ui/dropdown-menu';
import { useTranslation } from 'react-i18next';

export const ReduceTransparencyMenuItem = () => {
  const { t } = useTranslation();

  return (
    <DropdownMenuCheckboxItem
      checked={document.documentElement.dataset.transparency === 'reduced'}
      onCheckedChange={(checked) => {
        const preference = checked ? 'reduced' : 'default';
        document.documentElement.dataset.transparency = preference;
        localStorage.setItem('praxis-transparency', preference);
      }}
    >
      {t('navigation.labels.reduceTransparency')}
    </DropdownMenuCheckboxItem>
  );
};
