// Where the plugin answers for a phone. The worker's own scope is below them, beside Pi's worker, which keeps `/`.

const AT = "/x/shixu.blocklings/";

export const ALERTS_SCOPE = AT;
/** The worker that receives what Pi sends (`worker.js`). */
export const ALERTS_WORKER = `${AT}alerts.js`;
/** The page an iPhone puts on its Home Screen, and starts from there. */
export const PHONE_PAGE = `${AT}phone`;
export const PHONE_MANIFEST = `${AT}phone.webmanifest`;
/** Its picture while it starts, `<width>x<height>-<light|dark>.png`. */
export const PHONE_LAUNCH = `${AT}launch/`;
/** A bot's block as a picture, `<piece>-<tint>.png`. */
export const FACES = `${AT}face/`;
