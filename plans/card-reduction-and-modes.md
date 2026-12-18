# Card Reduction & Future Training Modes Plan

Notes from review of card-merging and deck-reduction options.

---

## Implemented Decisions

### #4 — Merge Exclusive Kanji Pairs into Single Cards (Done)
- Exclusive kanji pairs (kanji that only ever appear together across non-idiom vocabulary, e.g., `綺麗`, `挨拶`, `葡萄`, `箪笥`, `蝋燭`, `曖昧`, `絨毯`, `辻褄`, `咄嗟`, `灌漑`, `炬燵`, `岐阜` [`岐阜`/`岐阜県`], `沙汰` [`無沙汰`/`ご無沙汰`/`御無沙汰`]) are merged into single pair cards rather than tested as two separate kanji cards.
- **Do NOT** merge one-sided dependencies (`希`→`望`, `宇`→`宙`, `誕`→`生`, etc.).

### #5 — Remove Exceptions (`isIrregular` / Irregular Readings) from Main Deck (Done)
- Irregular / jukujikun exception word cards (`今日・きょう`, `大人・おとな`, `一日・ついたち`, etc.) are moved out of the main learning/review deck and surfaced on the **Exceptions** analytics page.
- **Kanji coverage rule:** Any kanji that *only* exists in exception cards (no regular reading card) keeps a representative exception card in the active deck so 100% of kanji remain represented.
- **Future feature note:** Build a dedicated **Exceptions Training** feature specifically for irregular / jukujikun words at a later date.

### #6 — Remove Rare Extra/Bunpro Readings (`< 3` Vocabulary Words) from Main Deck (Done)
- Rare bonus readings in `WK Extra` and `Bunpro` that appear in fewer than 3 vocabulary words are moved out of the main deck and listed on the **Exceptions** analytics page.
- **Kanji coverage rule:** All kanji must remain represented—if a kanji *only* has exceptional/rare readings (e.g., Bunpro-only kanji with `< 3` words), its primary/best card stays in the active deck.
- **Future feature note:** Include rare/exceptional readings in the dedicated Exceptions / Rare Readings training mode later.

### #3 — Progressive Kanji-Merged SRS Lifecycle (Done)
- Each kanji consolidates into one canonical SRS card (`日`, while merged pairs keep `岐阜・ぎふ` and sole-kanji exceptions keep `檸檬・れもん`). Individual reading tiles are still picked in Learning Select (`日・にち`, `日・じつ`).
- Learning a **new reading** for an existing kanji **resets the SRS** to `Beginner 1`.
- If the original card was **Intermediate 1 or higher**: **pause all prior readings** (`pausedReadings`) while training only the new reading until the kanji returns to **Intermediate 1**.
- If the original card was **Beginner** (`Beginner 1–4`): test **only the new reading through Beginner 2**, then return to randomized sentence selection across all active unlocked readings at **Beginner 3**.
- During review, merged cards display **only the reading used in the current sentence**.
- Legacy saved SRS entries with multiple separate reading cards for the same kanji automatically merge into one canonical kanji card reset to `Beginner 1` (single-reading entries preserve their current SRS stage and timers).

---

## Deferred / Planned for Later Builds

### #2 — Per-Reading Confidence Tracking via New "Testing" Option
- Rejected adding hidden per-reading confidence counters into the main SRS cards as over-engineered.
- Planned for a later build: a dedicated **"Testing"** mode that handles targeted assessment of individual readings.

### #7 — Phonetic / Contrast Family Testing
- Do not clutter the main SRS deck with merged contrast cards.
- Planned for a later build: build dedicated **contrast / phonetic-family testing** specifically for sound-alike / shared-radical groups (`清・晴・精・請・静`, etc.).

---

## Rejected
- **#1** Expanding single card per kanji via automatic in-place sentence unlocking + small stage nudge — **not accepted**.
