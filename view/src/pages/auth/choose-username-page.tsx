import { api } from '@/client/api-client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { NavigationPaths } from '@/constants/shared.constants';
import { handleError } from '@/lib/error.utils';
import { getPostLoginPath } from '@/lib/invite.utils';
import { nameSchema } from '@/lib/user.utils';
import { useAuthStore } from '@/store/auth.store';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import * as zod from 'zod';

const chooseUsernameFormSchema = zod.object({ name: nameSchema });

/** Where new users go after their first SSO login */
export const ChooseUsernamePage = () => {
  const { inviteToken } = useAuthStore();

  const { t } = useTranslation();
  const { state } = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const form = useForm<zod.infer<typeof chooseUsernameFormSchema>>({
    resolver: zodResolver(chooseUsernameFormSchema),
    defaultValues: { name: state?.suggestedName ?? '' },
  });

  const { mutate: saveUsername, isPending } = useMutation({
    mutationFn: api.updateUserProfile,
    onSuccess() {
      queryClient.resetQueries({ queryKey: ['me'] });
      navigate(getPostLoginPath(inviteToken), { replace: true });
    },
    onError(error: Error) {
      handleError(error);
    },
  });

  // Only the SSO callback page sets the state
  if (!state) {
    return <Navigate to={NavigationPaths.Root} replace />;
  }

  return (
    <div className="flex h-full flex-col items-center justify-center p-4 md:p-18">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-center text-2xl font-bold">
            {t('auth.prompts.chooseUsername')}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form
              onSubmit={form.handleSubmit((values) => saveUsername(values))}
              className="space-y-4"
            >
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('auth.labels.username')}</FormLabel>
                    <FormControl>
                      <Input type="text" autoComplete="username" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <Button type="submit" className="w-full" disabled={isPending}>
                {t('auth.actions.continue')}
              </Button>
            </form>
          </Form>
        </CardContent>
      </Card>
    </div>
  );
};
