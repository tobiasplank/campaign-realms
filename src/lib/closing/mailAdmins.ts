/** Sends every platform admin a mail in their language and look (plan documentation/20261225_plan_account_deletion.md, section 9) */
import type { Locale } from '../../i18n';
import { logApiError } from '../api/errors';
import { mailLook, type MailLook } from '../mail/colors';
import { mailLocale } from '../mail/crownRequest';
import { sendMail, type Mail } from '../mail/send';
import type { ServiceClient } from '../storage/media';

/** Whether at least one of them got it */
export async function mailAdmins(service: ServiceClient, write: (admin: { id: string; to: string; locale: Locale; look: MailLook }) => Mail): Promise<boolean> {
  const { data: admins, error } = await service.from('profiles').select('id').eq('is_admin', true).eq('is_banned', false);
  if (error) {
    logApiError('closing', 'Reading the admins failed', error);
    return false;
  }
  const sent = await Promise.all(
    admins.map(async ({ id }) => {
      const { data } = await service.auth.admin.getUserById(id);
      const to = data.user?.email;
      return to ? sendMail(write({ id, to, locale: mailLocale(data.user?.user_metadata ?? {}), look: mailLook(data.user?.user_metadata) })) : false;
    }),
  );
  return sent.some(Boolean);
}
