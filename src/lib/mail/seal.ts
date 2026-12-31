/**
 * The seal of the reader's theme beside the name in every mail, in one wax
 * that reads on light and dark. Our own mails bring the picture along
 * (sealPicture.ts), so opening them loads nothing. The sign-in service can't
 * attach files: its mails name an address on our own domain, one per built-in
 * theme and without any mark of the reader or the mail. Mail programs that
 * hold pictures back show the name alone.
 */

/** Edge in pixels at which mails show it */
export const MAIL_SEAL_EDGE = 40;
/** The file of a built-in theme: `-<theme>` before the ending, nothing for the default one */
export const mailSealPath = (suffix = ''): string => `/mail-seal${suffix}.png`;
/** The part of our own mails that holds the picture */
export const MAIL_SEAL_CID = 'seal';

/** Where the picture of a mail comes from */
export const ATTACHED_SEAL = `cid:${MAIL_SEAL_CID}`;
export const hostedSeal = (suffix = ''): string => `https://campaign-realms.eu${mailSealPath(suffix)}`;
