// Preview media owned by this Space: copies of the small playable sound
// effects embedded in the previous File Manager's snapshot, imported as
// build-time assets. Snapshot rows reference them by file name via their
// `media` field; rows without an entry here render their metadata-only state.

import dingBenar from "./assets/ding-benar.wav";
import fanfareSukses from "./assets/fanfare-sukses.wav";
import pop from "./assets/pop.wav";

export const MEDIA: Record<string, string> = {
  "ding-benar.wav": dingBenar,
  "fanfare-sukses.wav": fanfareSukses,
  "pop.wav": pop,
};
