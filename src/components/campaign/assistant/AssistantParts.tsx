/** The assistant's symbol in the navbar and its request for agreement on the start page, loaded after the page (fix plan documentation/20261223_audit_2a_fixplan.md, S8). */
import { later } from '../../base/Later';
import type { AssistantProps } from './AssistantConsent';

export const AssistantMenu = later<Pick<AssistantProps, 'lang' | 'campaignId'>>(() => import('./AssistantConsent').then((module) => ({ default: module.AssistantMenu })), { start: 'idle' });
export const AssistantConsent = later<AssistantProps>(() => import('./AssistantConsent'), { start: 'idle' });
