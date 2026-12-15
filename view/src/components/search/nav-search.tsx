import { SearchDialog } from '@/components/search/search-dialog';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { useIsDesktop } from '@/hooks/use-is-desktop';
import { useSearchPanel } from '@/hooks/use-search-panel';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MdSearch } from 'react-icons/md';

interface Props {
  channelId?: string;
}

export const NavSearch = ({ channelId }: Props) => {
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  const isDesktop = useIsDesktop();
  const searchPanel = useSearchPanel();
  const { t } = useTranslation();
  const label = t('actions.search');

  const toggleSearch = () => {
    if (!isDesktop) {
      setIsDialogOpen(true);
    } else if (searchPanel.isOpen) {
      searchPanel.close();
    } else {
      searchPanel.open(channelId);
    }
  };

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            aria-label={label}
            aria-controls={isDesktop ? 'search-panel' : undefined}
            aria-expanded={isDesktop ? searchPanel.isOpen : isDialogOpen}
            onClick={toggleSearch}
            variant="ghost"
            size="icon"
            className="control-focus @3xl:bg-background dark:@3xl:bg-card @3xl:hover:bg-accent @3xl:w-auto @3xl:gap-2 @3xl:border @3xl:pr-3.5 @3xl:pl-1 @3xl:shadow-(--floating-shadow)"
          >
            <span className="@3xl:bg-praxis-coral-dark flex items-center justify-center @3xl:size-7 @3xl:rounded-full @3xl:text-white">
              <MdSearch className="size-5 @3xl:size-4.5" />
            </span>
            <span className="hidden @3xl:inline">{label}</span>
          </Button>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
      <SearchDialog
        open={!isDesktop && isDialogOpen}
        onOpenChange={setIsDialogOpen}
        defaultChannelId={channelId}
      />
    </>
  );
};
