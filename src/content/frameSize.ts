/** A child frame that only describes itself: script-written, srcdoc, or the size of an advert. */
export function smallFrame(): boolean {
  return (location.protocol !== 'http:' && location.protocol !== 'https:') || innerWidth < 480 || innerHeight < 360;
}
