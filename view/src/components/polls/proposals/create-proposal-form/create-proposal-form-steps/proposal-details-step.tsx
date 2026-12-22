import { type WizardStepProps } from '@/components/shared/wizard/wizard.types';
import { AttachedImagePreview } from '@/components/images/attached-image-preview';
import { ImageInput } from '@/components/images/image-input';
import { useAuthData } from '@/hooks/use-auth-data';
import { ProposalActionPicker } from '../proposal-action-picker';
import { type PollActionType } from '@/types/poll-action.types';
import { type ControllerRenderProps, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { MdImage } from 'react-icons/md';
import { validateImageInput } from '@/lib/image.utilts';
import { useWizardContext } from '../../../../shared/wizard/wizard-hooks';
import { Button } from '../../../../ui/button';
import {
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '../../../../ui/form';
import { Textarea } from '../../../../ui/textarea';
import { type CreateProposalFormSchema } from '../create-proposal-form.types';

export const ProposalDetailsStep = ({ isLoading }: WizardStepProps) => {
  const form = useFormContext<CreateProposalFormSchema>();
  const { onNext } = useWizardContext();
  const { isAnon } = useAuthData();
  const { t } = useTranslation();

  const action = form.watch('action');

  const handleProposalActionChange = (
    value: PollActionType,
    field: ControllerRenderProps<CreateProposalFormSchema>,
  ) => {
    field.onChange(value);
    if (isAnon && value !== 'test') {
      form.setError('action', {
        type: 'manual',
        message: t('proposals.errors.registerToCreateNonTestProposals'),
      });
    } else {
      form.clearErrors('action');
    }
  };

  if (isLoading) {
    return (
      <div className="text-muted-foreground text-sm">
        {t('actions.loading')}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <FormField
          control={form.control}
          name="action"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('proposals.labels.actionType')}</FormLabel>
              <ProposalActionPicker
                value={field.value}
                onChoose={(value) => handleProposalActionChange(value, field)}
              />
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="space-y-0.5">
          <FormField
            control={form.control}
            name="body"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('proposals.labels.body')}</FormLabel>
                <FormControl>
                  <Textarea
                    {...field}
                    placeholder={t('proposals.placeholders.body')}
                    className="w-full resize-none md:min-w-md"
                    autoComplete="off"
                    rows={4}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="images"
            render={({ field }) => (
              <FormItem>
                {field.value.length > 0 && (
                  <FormLabel className="mt-3.5">
                    {t('images.labels.attachedImages')}
                  </FormLabel>
                )}
                <AttachedImagePreview
                  selectedImages={field.value}
                  handleRemove={(name) =>
                    field.onChange(
                      field.value.filter((image) => image.name !== name),
                    )
                  }
                />
                <ImageInput
                  multiple
                  onChange={(images) => {
                    try {
                      validateImageInput(images);
                      field.onChange(images);
                      form.clearErrors('images');
                    } catch (error) {
                      form.setError('images', {
                        message:
                          error instanceof Error
                            ? error.message
                            : 'Invalid image.',
                      });
                    }
                  }}
                >
                  <Button type="button" variant="ghost" size="sm">
                    <MdImage className="size-5" />
                    {t('images.labels.attachImages')}
                  </Button>
                </ImageInput>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
      </div>

      <div className="flex justify-end">
        <Button
          onClick={onNext}
          disabled={!action || (isAnon && action !== 'test')}
        >
          {t('actions.next')}
        </Button>
      </div>
    </div>
  );
};
