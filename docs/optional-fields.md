# How to find a value that crosses a boundary and never arrives

The bug is not "a field is missing". It is that a value is read on one side of a boundary and never written on the other, and the read has a default that looks like a real value. Nothing throws, the compiler is quiet, and the screen shows a plausible number or an empty area. That is why it survives: it reads as a design decision, not a defect.

Two things make it possible, and both are worth recognising on sight. First, the type declares the field optional, because one of its producers cannot supply it. Optionality is where the silence is stored: the compiler has been told that absence is normal. Second, the type has more than one producer. One fills the field properly, the other does not. The tests usually exercise the one that fills it; the running app takes the other. That split is the whole trick, and it is why "the field works" and "the field works on the screen" are two different claims.

So the method is not to read the app. It is to take one type that crosses a boundary and account for every field on it.

For each field, list its writers and its readers, then ask a single question: which writer actually runs on the path this screen takes?

Writers are easy to enumerate: the object literals that build the value, the mapping functions that translate an API or SDK payload into it, the state patches that merge a partial into it, and the initial default. Readers are just as easy: property access on the value, prop passing, destructuring.

A field with readers and no writer on the live path is this bug. A field with two writers where only one runs is the same bug in a better disguise.

Then rank what you find by what the default looks like on screen. A fallback that reads as a value - 0%, 100%, "40 songs", a highlight that does not move - is more dangerous than one that reads as broken, because nobody reports it. Broken gets a ticket; plausible gets shipped.

Two examples fell out of this in a minute. The lyrics clock read a position anchor off the playback snapshot; the only writer in the codebase was the soloist engine, the Spotify engine never wrote it, so the reader returned zero and the sung line stood still while the progress bar moved. And the tape at the top of Liked songs had a label built for "40 of 800 songs"; the caller passed null or undefined and never the number, so the short form always won, while the page object had held the number the whole time.

Neither was found by looking at the screen. Both were found by writing down, for one type, who writes each field and who reads it, and noticing that on the screen's own path the two lists never met.

The habit worth keeping: when a field is optional, ask which producer leaves it out and what the screen shows when it does. If the answer is "a number that looks fine", you have found one.

## The two that got through

**The anchor.** The playback snapshot carries an optional position anchor: the point the position was sampled at, so a reader can advance the clock between reports. The lyrics clock read it and returned zero when it was absent. The soloist engine wrote it; the Spotify engine, the one the app actually runs on, never did. The fallback was a number, so nothing looked broken: the sung line stood still while the progress bar moved. Readers and writers both existed, on different paths.

**The tape total.** The tape at the head of Liked songs takes a count and a total, and says "40 of 800 songs" only when the total is a number larger than the count. The caller passed null when the list was complete and undefined when it was not, and never the total, which the page object had all along. The label fell back to "40 songs" without a word. The defect was in the argument, not in the label.
