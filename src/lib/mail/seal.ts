/**
 * The seal of the default theme beside the name in every mail, in one wax that
 * reads on light and dark. Our own mails bring the picture along, so opening
 * them loads nothing. The sign-in service can't attach files: its mails name
 * one fixed address on our own domain, the same for everyone and without any
 * mark of the reader or the mail. Mail programs that hold pictures back show
 * the name alone.
 */

/** Edge in pixels at which mails show it */
export const MAIL_SEAL_EDGE = 40;
export const MAIL_SEAL_PATH = '/mail-seal.png';
/** The part of our own mails that holds the picture */
export const MAIL_SEAL_CID = 'seal';

/** Where the picture of a mail comes from */
export const ATTACHED_SEAL = `cid:${MAIL_SEAL_CID}`;
export const HOSTED_SEAL = `https://campaign-realms.eu${MAIL_SEAL_PATH}`;
