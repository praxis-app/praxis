import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useTranslation } from 'react-i18next';
import { LuLoaderCircle, LuWifiOff } from 'react-icons/lu';

interface Props {
  isRetrying: boolean;
  onRetry: () => void;
}

export const ConnectionLostScreen = ({ isRetrying, onRetry }: Props) => {
  const { t } = useTranslation();

  return (
    <div className="safe-area flex min-h-dvh">
      <div className="flex flex-1 items-center justify-center px-4">
        <Card role="status" className="w-full max-w-sm gap-4 md:max-w-sm">
          <CardHeader>
            <CardTitle className="flex items-center justify-center gap-2.5 text-lg">
              <LuWifiOff className="text-muted-foreground size-5 shrink-0" />
              <h1 className="text-balance">{t('prompts.connectionLost')}</h1>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground text-sm text-pretty">
              {t('prompts.connectionLostDescription')}
            </p>
          </CardContent>
          <CardFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onRetry}
              disabled={isRetrying}
              className="w-full"
            >
              {isRetrying && <LuLoaderCircle className="animate-spin" />}
              {t('actions.retry')}
            </Button>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
};
