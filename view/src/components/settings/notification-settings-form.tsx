import { api } from '@/client/api-client';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
} from '@/components/ui/form';
import { Switch } from '@/components/ui/switch';
import { usePushNotifications } from '@/hooks/use-push-notifications';
import { handleError } from '@/lib/error.utils';
import { cn } from '@/lib/shared.utils';
import {
  type UserConfigReq,
  type UserConfigRes,
} from '@/types/user-config.types';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

interface Props {
  userConfig: UserConfigRes;
}

type ToggleName = keyof UserConfigReq;

type NotificationSettingsValues = Required<UserConfigReq> & {
  pushNotificationsEnabled: boolean;
};

const TOGGLES: ToggleName[] = [
  'messageNotificationsEnabled',
  'replyNotificationsEnabled',
  'proposalNotificationsEnabled',
  'roleNotificationsEnabled',
];

export const NotificationSettingsForm = ({ userConfig }: Props) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const {
    isAvailable,
    isBlocked,
    isSubscribed,
    needsResubscription,
    setPushEnabled,
  } = usePushNotifications();

  const form = useForm<NotificationSettingsValues>({
    defaultValues: {
      ...toConfigValues(userConfig),
      pushNotificationsEnabled: isSubscribed,
    },
  });

  useEffect(() => {
    form.resetField('pushNotificationsEnabled', { defaultValue: isSubscribed });
  }, [form, isSubscribed]);

  const { mutate: saveSettings, isPending } = useMutation({
    mutationFn: async (values: NotificationSettingsValues) => {
      const { dirtyFields } = form.formState;

      const pushNotificationsEnabled = dirtyFields.pushNotificationsEnabled
        ? await setPushEnabled(values.pushNotificationsEnabled)
        : values.pushNotificationsEnabled;

      const changed = TOGGLES.filter((name) => dirtyFields[name]);
      if (!changed.length) {
        return { userConfig: null, pushNotificationsEnabled };
      }

      const payload: UserConfigReq = {};
      for (const name of changed) {
        payload[name] = values[name];
      }
      const { userConfig: updated } = await api.updateUserConfig(payload);
      return { userConfig: updated, pushNotificationsEnabled };
    },
    onSuccess: ({ userConfig: updated, pushNotificationsEnabled }) => {
      if (updated) {
        queryClient.setQueryData(['users', 'me', 'configs'], {
          userConfig: updated,
        });
      }
      form.reset({
        ...(updated ? toConfigValues(updated) : form.getValues()),
        pushNotificationsEnabled,
      });
    },
    onError: (error: Error) => {
      handleError(error);
    },
  });

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit((values) => saveSettings(values))}
        className="flex flex-col"
      >
        {isAvailable && (
          <FormField
            control={form.control}
            name="pushNotificationsEnabled"
            render={({ field }) => (
              <FormItem className="flex flex-row items-center justify-between border-b py-6 first:pt-1">
                <div className="space-y-0.5 pr-4">
                  <FormLabel>{t('settings.names.pushNotifications')}</FormLabel>
                  <FormDescription>
                    {isBlocked
                      ? t('settings.descriptions.pushNotificationsBlocked')
                      : needsResubscription
                        ? t('settings.descriptions.pushKeyChanged')
                        : t('settings.descriptions.pushNotifications')}
                  </FormDescription>
                </div>
                <FormControl>
                  <Switch
                    checked={field.value}
                    onCheckedChange={field.onChange}
                    disabled={isPending || isBlocked}
                    aria-label={t('settings.names.pushNotifications')}
                  />
                </FormControl>
              </FormItem>
            )}
          />
        )}

        {TOGGLES.map((name, index) => (
          <FormField
            key={name}
            control={form.control}
            name={name}
            render={({ field }) => (
              <FormItem
                className={cn(
                  'flex flex-row items-center justify-between border-b py-6 first:pt-1',
                  index === TOGGLES.length - 1 && 'border-b-0',
                )}
              >
                <div className="space-y-0.5 pr-4">
                  <FormLabel>{t(`settings.names.${name}`)}</FormLabel>
                  <FormDescription>
                    {t(`settings.descriptions.${name}`)}
                  </FormDescription>
                </div>
                <FormControl>
                  <Switch
                    checked={!!field.value}
                    onCheckedChange={field.onChange}
                    disabled={isPending}
                    aria-label={t(`settings.names.${name}`)}
                  />
                </FormControl>
              </FormItem>
            )}
          />
        ))}

        <div className="flex justify-end">
          <Button
            type="submit"
            disabled={isPending || !form.formState.isDirty}
            className="w-20"
          >
            {t('actions.save')}
          </Button>
        </div>
      </form>
    </Form>
  );
};

const toConfigValues = (config: UserConfigRes): Required<UserConfigReq> => ({
  messageNotificationsEnabled: config.messageNotificationsEnabled,
  replyNotificationsEnabled: config.replyNotificationsEnabled,
  proposalNotificationsEnabled: config.proposalNotificationsEnabled,
  roleNotificationsEnabled: config.roleNotificationsEnabled,
});
