# Changelog

## 0.16.11

- **Stand the player upright**: the new flat/upright button next to the grip turns the floating player into a slim column you can park along a side of the window. The buttons stack, the seek bar runs from top (start) to bottom (end), and the status line shows when you hover the player. The voice and volume pop-ups and the seek preview open on the side facing the page. Click the button again to lay it flat.
- Each site remembers the player's layout along with where you put it. Double-clicking the grip puts it back in the corner and keeps the layout.

## 0.16.10

- **Move the floating player** when it covers something on the page: drag it by the grip (⋮⋮) on its left edge. Each site remembers where you put it, and it always stays fully on screen. Double-click the grip to put it back in the bottom-right corner. With the grip focused, arrow keys move it too (Shift for bigger steps, Home or Esc for the corner).
- When the player sits in the top half of the window, its voice and volume pop-ups and the seek-bar preview open below it instead of off the top of the screen.

## 0.16.9

- **Course overview pages read their description** (for example a Google Skills course page such as "Engineer AI Agents with Agent Development Kit (ADK)"): when another block of text in the main content is nearly as strong as the one Spokify picked, it reads the part of the page they share. Before, only the "Skill badges" paragraph was read and the course description above it was skipped.
- Buttons built as custom elements (like "Start challenge" or "Learn more" on Google Skills) are no longer read, the same as ordinary buttons.

## 0.16.8

- **Lessons are read whole when their later sections show text only on click** (for example the Google Skills lesson "Build Agent Skills with Google"): the video transcript (read after its **Transcript** title, expanding it when reached), short titles like "Course outline", and each marker's pop-up ("Click each marker to reveal content") are read. Before, only the first text section was read, because the rest showed almost no text until clicked.

## 0.16.7

- **Marker pop-ups in Articulate Rise lessons are read** (for example Google Skills courses such as "The local ADK development loop"): each marker's description is read right after its title, and reading opens the pop-up when it gets there. Before, only the titles were read, because the page hides the description from screen readers until the marker is clicked.

## 0.16.6

- **Choose where Spokify keeps its files** (Settings → Storage → **Choose a folder…**): downloaded voices (60 to 330 MB each) and saved audio can live in a folder on another drive instead of the browser profile on the system drive. Spokify puts them in a "Spokify" folder inside the one you pick: voices in `voices`, and saved audio as ordinary audio files in `saved audio`. Voices and saved audio already downloaded move there, without downloading anything again. **Choose another folder…** moves everything to the new folder; **Use the browser's storage again** moves saved audio back. Voices in the folder survive removing Spokify: pick the same folder after reinstalling and nothing downloads again.
- The browser may ask again for permission to use the folder after a restart (choose "Allow on every visit" to stop that). Until it's allowed, the popup shows **Allow access**, and Spokify doesn't download voices to the system drive in the meantime.
- **Summarize** and **Save as audio** in the popup are proper outlined buttons again; in 0.16.5 they were hard to see.

## 0.16.5

A cleaner popup:

- **Sliders look the same everywhere**: Speed and Volume have a thin track filled up to a round handle, instead of the browser's own slider (grey bars on Windows). They sit side by side, with the value on the right of each label. The settings page uses the same sliders.
- **Menus** are all the same height with their own arrow, and long names (like the Auto engine) end in "…" instead of running past the edge. The settings page uses the same menus.
- **Buttons have icons**: Read page, Read selection, Summarize and Save as audio, and a gear at the top for all settings.
- **Player**: while reading, a tinted bar shows previous, a round play/pause, next and stop, with the reading status under it.
- **Fits without scrolling**: the popup stays within the browser's 600px popup height, even with the player, a two-line status and the engine note showing.
- Light and dark themes are both styled.

## 0.16.4

Course pages that show their text only when you click were read in part. On Google Skills:

- **Every tab is read**: tabs that build only the open tab's text (such as "Era 1 / Era 2 / Era 3") were read for the first tab only, and their names were read in a row before it. Each tab's name is now read once, followed by its text, and reading opens each tab as it gets there. On the lesson tested, reading went from 57 to 66 lines.
- **Markers on a picture are read** ("Click each marker to reveal content"): the text in each marker's pop-up was skipped. Each pop-up is now read in place, its title then its text, and reading opens it while it's read and closes it after.
- **Accordions that weren't read at all are read** ("Click each arrow to reveal content"): each step's title is read once, then its text, and reading expands each step as it gets there.
- **Flip cards turn over**: cards whose back is hidden by a 3D turn had their back read without being flipped. Reading now turns the card over when it gets to the back.

When you start reading a page with such tabs or markers, they open and close briefly while Spokify collects their text. Saving as audio and AI summaries include their text too. Other pages (Wikipedia, MDN) read exactly as before.

## 0.16.3

- **Section titles are read once**: on lessons with expandable sections (such as the blue titles of an accordion on Google Skills), the title could be read twice: once as text and once as the section's title, when the title bar isn't a real button, or when the section repeats its title as a heading inside. Each title is now read once, followed by its text. Accordions with ordinary buttons read as before.

## 0.16.2

- **Reading pauses at code blocks**: after saying "Code example." Spokify now pauses with the code highlighted, so you can read it, instead of going straight on to the next line. Press play (or Space, Alt+Shift+P or a media key) to go on with the text after the code; Next goes to that text, Previous to the text before the code. The player shows "Paused at the code · press play to go on". Works with every voice: Kokoro, Supertonic, Piper and Lite.
- **Code blocks setting**: Settings → Reading → **Code blocks** chooses between pausing (the default), saying "Code example." and going on (as in 0.16.1), or reading the code out (as before 0.16.1). Code you select and read is always read out, and saved audio just says "Code example.".

## 0.16.1

- **Lessons inside frames are read**: course sites such as Google Skills show the lesson in a frame from another site, and Spokify used to read only the menus around it, or say "Nothing to read here" for text selected in the lesson. Spokify now runs inside frames too. **Read page** reads the lesson frame when it holds the page's main text, and **Read selection**, the shortcut and the right-click menu read text selected inside a frame. Highlighting, the player, auto-scroll and saving as audio work in the frame, and a right-click inside a frame reads that frame.
- **Whole lessons are read on Google Skills**: its lessons are built from sections that each carry their own ID and style number, so Spokify read only the section with the most text (sometimes just one tabs section) and skipped the rest. Sections are now matched without those IDs, and when one sits inside another (a tab inside a lesson section) the whole lesson is read. On the course tested, every page went from reading part of the lesson (as little as 9 of 54 lines) to all of it.
- **Code blocks are skipped**: instead of reading code out symbol by symbol, Spokify says "Code example." and highlights the block, then carries on with the text after it. Code inside a sentence (like `output_schema`) is still read, and so is code you select and ask to have read. Plain preformatted text, such as a poem, is read as before.
- **Flip cards marked by class names are read on both sides**: the backs of Google Skills flip cards were skipped (Spokify recognised only Rise's "Front of card" / "Back of card" labels).
- Pages with nested lists of sections read more fully elsewhere too: the Python tutorial now includes its introduction and last section. Wikipedia, MDN, GitHub releases, The Verge, BBC News, Hacker News, React and web.dev read exactly as before.

## 0.16.0

- **Highlight colors**: Settings → Reading → **Highlight colors** lets you pick how the sentence being read and the word being spoken are highlighted. Six ready-made combos (Amber, the colors Spokify always used, plus Sky, Mint, Rose, Lavender and High contrast) or **Custom**, with your own colors for the sentence, the word and the word's text. A preview shows the choice, and it applies at once to pages, PDFs and Google Docs being read and to the summary panel.

## 0.15.0

- **Volume control**: a Volume slider under Speed in the toolbar popup and on the settings page, and a speaker button on the on-page player that opens a volume slider (drag it or use the arrow keys). It goes from 0 to 100% in 5% steps, is saved with your settings, and changes the sound at once, even mid-sentence. It works with every voice: Kokoro, Supertonic, Piper and the Lite system voices (which restart the sentence from the current word at the new volume, as they do for a speed change). The player's speaker icon shows muted, low or full volume.

## 0.14.6

- **The welcome page tells Windows users how to give Kokoro the fast GPU**: on Windows the browser ignores Spokify's request for the high-performance GPU, and WebGPU gets the GPU the browser runs on, usually the integrated one. In Opera this can mean no WebGPU at all. When Kokoro has no GPU, was too slow, or runs on Intel graphics, the welcome page now says to set the browser to **High performance** in Windows Settings → System → Display → Graphics and restart it. On an RTX 3050 laptop this took Kokoro from 0.79× to 8.7× real time.

## 0.14.5

- **Changing the voice while reading works when Auto has switched engines**: the popup and settings page guessed which voices applied from the computer's speed results, so when Auto had moved to Supertonic, Piper or Lite voices mid-read, they could show the Kokoro list. Picking a voice there changed a setting the speaking engine doesn't use, and nothing changed. While reading, they now show the voices of the engine that is actually speaking, with a note when that isn't the one chosen. (The player's own voice menu already did this.)

## 0.14.4

- **Kokoro no longer loses WebGPU on some Windows laptops with two GPUs**: since 0.14.2 Spokify asks the browser for its high-performance GPU, and on some of those laptops Chrome answers with no GPU at all although WebGPU works. Spokify then said "This browser has no WebGPU" and used Supertonic. It now falls back to the browser's default GPU, as before 0.14.2.
- The voice engine runs on exactly the GPU Spokify picked, so the welcome page, popup and engine always agree.
- Diagnostics shows whether the GPU came from the high-performance request or the browser's default. If it's the default, set the browser to **High performance** in Windows Settings → System → Display → Graphics and restart it, so the browser can use the NVIDIA/AMD card.

## 0.14.3

- **Fairer GPU speed check**: the first time Kokoro speaks a sentence of a new length, the GPU builds code for it, which on Windows takes longer than the speaking. Auto timed that run, so an RTX 3050 measured 0.79× real time and was marked too slow. Spokify now speaks the test sentence twice and times only the second run. Updating forgets an earlier "graphics too slow" result once more, so Auto times the GPU again.
- Every GPU check (welcome page, popup, settings, the audio host and the voice engine) now asks for the high-performance GPU, so they all agree on laptops with two.
- The welcome page says why it picked Supertonic: Supertonic chosen in the settings, Kokoro measured too slow, or no WebGPU. It used to say "This browser has no WebGPU" in all three cases.

## 0.14.2

- **Kokoro uses the fast GPU on laptops with two**: on laptops with integrated graphics plus an NVIDIA or AMD card (e.g. an RTX 3050), the browser gave Kokoro the integrated GPU, which ran it at 0.45× real time, so Auto switched to Supertonic. Spokify now asks for the high-performance GPU.
- Updating forgets an earlier "graphics too slow" result, so Auto times the GPU again.
- The "graphics too slow" notice and the diagnostics page name the GPU that was used. If it still isn't the NVIDIA/AMD card, set the browser to **High performance** in Windows Settings → System → Display → Graphics.

## 0.14.1

- **Space to pause and resume** (Settings → Reading, off by default): while a page is being read, Space pauses and resumes instead of scrolling. It only does so when nothing on the page has focus, so Space still types in text fields and presses buttons, checkboxes and video controls. **Alt+Shift+P** works as before. The pause tooltip in the player shows Space when it's on.

## 0.14.0

- **More keyboard shortcuts**: stop, read the page from the beginning, faster, slower and save as audio can now have keys, set at `chrome://extensions/shortcuts` (or Settings → **Change shortcuts**). The browser lets an extension set only four keys by default; those stay Alt+Shift+R, P, `.` and `,`.
- **Keys on a page being read**, with no setup: **Alt+Shift+S** stop, **Alt+Shift+=** faster, **Alt+Shift+-** slower (the numpad + and − work too), **Alt+Shift+J** jump to the sentence being read. They work the same on Windows, Linux and macOS (Option+Shift on a Mac) and on any keyboard layout.
- **Shortcuts in tooltips**: hovering a button in the player or the popup shows its shortcut, as set in your browser (⌥⇧ on a Mac, Alt+Shift elsewhere). The settings page lists both kinds.

## 0.13.1

- **Saving audio works on Windows**: it stopped with "This specific encoder configuration (mp4a.40.2, 64000 bps…) is not supported". Windows' AAC encoder only takes a few bitrates, so Spokify now checks which one the encoder accepts before it starts: 64 kbps, else 96 kbps (Windows, about 0.7 MB per minute), else Opus in a `.webm`.
- **Saving happens in a dialog on the page**, not in a new tab: it shows the progress, then lets you play and download the file. Closing the dialog doesn't stop the saving. (Pages that won't show it get the dialog in a tab of its own.)
- **Saved audio list**: every file you save is kept in Settings → **Saved audio** (also linked from the popup), with play, download and delete. Files stay on your computer until you delete them.
- README: a demo of a page being read, a sample of the voice, and screenshots; the store screenshots show the current player, the save dialog and the pronunciation settings.

## 0.13.0

- **Save as audio**: save a page (or the selected text) as an audio file to listen to later, from the popup's **💾 Save as audio** button or the right-click menu. A tab shows the progress, then downloads the file and lets you play it. The file is an `.m4a` that plays on phones, Windows and Mac (about 0.5 MB per minute); browsers without an AAC encoder (e.g. Chromium on Linux) get a `.webm`. It's voiced on your computer with your natural voice, at your reading speed up to 1.5×. The browser's Lite voices can't be recorded, so Lite mode saves with a natural voice. PDFs and Google Docs open in Spokify's reader first, then save.
- **Fix how a word is said**: if a voice says a word wrong, tell it how to say it in Settings → **Pronunciation** ("GCP" as "G C P", "Usage" as "use age"), or select the word on a page, right-click, and choose **Fix how Spokify says…**. Fixes can be phrases, apply to every voice, saved audio and samples, and keep the word highlight on the words as written. A fix in lowercase works however the word is capitalized; one with capitals (like "US") only when written exactly that way.
- **Lite mode: slow-starting system voices no longer go silent**: 0.12.1 spoke a sentence again if the system voice hadn't started within 3 seconds, but a voice the system has to load first can take that long, and cancelling it just as it started left the browser's speech stuck. Spokify now waits 10 seconds, and tries again only once.

## 0.12.1

- **Supertonic says short titles clearly**: Supertonic is unsteady on very short texts, and titles came out slurred or missing a word ("Generative fallback" as "Fall back.", "Data store agents" as "Take it. Store agents."), most often with voices F2 and F4. Texts under 40 characters are now spoken after a short lead-in sentence, so the title lands mid-speech where the voice is steady, and the lead-in is cut off at the pause before the title. If the voice doesn't pause there, Spokify renders it again, and as a last resort speaks the title on its own as before. Checked with a speech recognizer (Whisper) over all ten voices: titles heard exactly went from about 86% to 95%, and from 81% to 95% with F1, F2 and F4.
- **Lite mode no longer goes silent after a speed or voice change**: changing the speed or the system voice while a sentence was starting made Spokify start it twice, and the second start cancelled the first mid-way, which can leave the browser's speech stuck (reading looks active but nothing is spoken) until the browser restarts. Only the latest start goes ahead now, and if speech doesn't begin within 3 seconds Spokify tries again. Long sentences are also given to the system voice in pieces of up to 160 characters, as browser speech can stall on long texts.

## 0.12.0

- **Seek bar**: the player now has two rows, the buttons on top and a full-width progress bar below. Click or drag the bar to continue reading from that point; hovering it shows the sentence number and its first words. With the bar focused, the arrow keys, Page Up/Down, Home and End move it, and reading jumps when you stop pressing (or at once with Enter).
- **Long sentences keep their flow**: sentences were cut into pieces of 160 characters at a comma, and each piece was voiced on its own, so a long sentence broke off mid-way ("…in specific flows, pages," then "or parameter filling)."). Sentences up to 300 characters are now voiced whole, and longer ones are cut into even halves at the comma nearest the middle.
- **Supertonic drops the first word less often**: some renders opened with a long silence or a faint mumble and then squeezed the words into the time left, so a title like "When to use it" came out as "to use it". It depends on the model's random starting point, so a clip that starts late is now rendered again (up to three times) and the one that starts speaking soonest is kept. Checked with a speech recognizer over all ten voices: late starts went from 6% of short titles to none. Some short titles can still come out slurred.

## 0.11.2

- **Opera: the first summary after starting Opera no longer says Web AI is off.** Opera starts its AI service on the first request and reports it as unavailable for a few seconds while it starts. Spokify now shows "Starting Opera's Web AI…" and waits up to 15 seconds before deciding Web AI is really off.

## 0.11.1

- **AI summaries in Opera**: Opera's Web AI provides the same on-device summarizer as Chrome, so summaries work in Opera once you turn on Settings → Web AI API (Macs with Apple silicon and 64-bit Windows). Until then, the summary panel and settings page explain how to turn it on, instead of saying Opera can't be used.
- Ready for the Chrome Web Store and Opera add-ons: privacy policy, store listing, screenshots, and `npm run package` to build the upload.

## 0.11.0

- **AI summaries**: summarize a page (or selected text) from the popup's **✨ Summarize** button, the right-click menu, or a shortcut you set. The summary appears in a panel on the page as it's written, with **Read aloud** and **Copy**. Spokify uses the AI built into your browser (Gemini Nano in Chrome, Edge's own model in Edge, version 138 or later), so pages never leave your computer and there's nothing to pay. The first time, the browser downloads its model (a few GB); the panel and the settings page have a Download button. Long pages are summarized part by part, then as a whole. Opera's Aria and other browsers' assistants can't be used by extensions, and the panel says so.
- **Settings page** (popup → **All settings**): voice and engine with a **Play a sample** button, speed, the page buttons, AI summaries (whether your browser's AI is ready, download it, style: key points or a short paragraph, length), keyboard shortcuts, how much space downloaded voices take, and the version. The popup keeps the quick controls.
- PDFs and Google Docs can be summarized too (they open in Spokify's reader first).

## 0.10.1

- **Supertonic no longer mumbles short titles**: on short texts ("Step one", "Usage limits") the voice was given about twice the time it needed and filled it with a quiet mumble in place of the first word. Short texts now get a time that fits their length; sentences are unchanged.
- **The first sound of a sentence isn't cut off**: speech started almost at the very beginning of each clip, and audio devices that need a moment to start (common on Windows and with Bluetooth headsets) dropped it. Every clip now starts with a short silence before the first word, and the word highlight follows it.

## 0.10.0

- **Flip cards are read front and back**: each card's front is read, then its back, and Spokify turns the card over as it gets there. Stacks of cards ("1 of 4") are read card by card, moving the stack along. The "Click to flip" hint isn't read.
- Slides hidden with `visibility: hidden` (as Rise's card stacks do) were skipped even though the carousel was read. They're read now.
- Quiz questions and their answer options were already read. The correct answers aren't on the page until you submit, so Spokify can't read them in advance.

## 0.9.0

- **Pages that load as you scroll** (e.g. Rise lessons): Spokify kept reading only what was on the page when you pressed play. Near the end it now checks for text the page has loaded since and carries on without a pause. At the very end it scrolls down a little to let the page load more, and continues if anything appears.
- **Expandable sections are read**: collapsed sections ("Click + to expand") are read in order, title first, and expanded as reading gets there. Works with sections built the standard accessible way. Hidden text without a matching expand button is still skipped.

## 0.8.0

- **Carousels are read too**: step-by-step boxes and slide carousels (e.g. "Click the arrows to learn more" in Rise lessons) are read slide by slide. Spokify moves the carousel to each slide as it gets there, so you can follow the highlight. Works with carousels built the standard accessible way.
- The word highlight could sit one letter early (" comprehensiv" instead of "comprehensive") after a double space in the page's text. Positions now stay exact however the page's spacing looks.

## 0.7.0

- **Tabs are read too**: on pages with tabs (e-learning lessons such as Google Cloud Skills courses, docs sites), Spokify reads every tab in order, saying the tab's name first, and switches to each closed tab as it gets there, so you can see and follow the highlighted text. It works with any site that marks its tabs up the standard (accessible) way. Closed accordions are still skipped.

## 0.6.1

- E-learning lessons with tabs (Articulate Rise, e.g. Google Cloud Skills courses): Spokify read only the open tab and skipped the introduction, headings and other blocks around it. The tab's text sits deeper in the page than Spokify looked, so it now looks further up and reads the whole lesson.
- Screen-reader-only text ("(opens in a new tab)" after links, hidden carousel counters) is no longer read. It used to break sentences in two.

## 0.6.0

- **Read from here while listening**: while Spokify is reading a page, hover any sentence and a small play button appears in the margin next to it. Click it to continue reading from that sentence. Hovering the button underlines the sentence it will start from. It works on web pages, PDFs and Google Docs, and you can turn it off in the popup.

## 0.5.0

- **Supertonic voices** (Supertone's Supertonic 2): natural voices that run on the processor, closer to Kokoro than Piper. One ~263 MB download, 10 voices (5 female, 5 male), ~8× faster than real time on an M1. **Auto** now goes Kokoro (fast graphics) → Supertonic (fast processor) → Piper; each step is timed when the voice loads, and the popup says why it stepped down. Choosing Auto again re-tests.
- **Read a selection in one click**: select text and a small **Read** button appears next to it; it reads just that. Works on web pages, PDFs and Google Docs. Turn it off in the popup. **Alt+Shift+R** now reads the selection when text is selected (otherwise the page).

## 0.4.2

- E-learning and app-like pages (e.g. Google Cloud Skills courses built with Articulate Rise): Spokify read only text hidden in a closed accordion, so nothing on screen was highlighted. Hidden text no longer decides what the article is, the whole lesson is read (headings included), and the page title isn't read twice.
- Auto-scroll and the jump-to-highlight button work on pages that scroll inside a panel rather than the window.

## 0.4.1

- Sentences ending in a single capital letter end there: "World War I. The war ended" was read as one sentence. A letter followed by a period now ends the sentence when the next word usually starts one (The, It, He…), or when it's a Roman numeral after a numbered word (War, Chapter, Part, Act…). Initials stay joined ("John F. Kennedy", "J. R. R. Tolkien").

## 0.4.0

- **Piper voices**: natural-sounding voices that run on the processor (~63 MB each, 10–15× faster than real time on an M1). 14 English voices (US and UK). **Auto** now uses Kokoro when the graphics keep up and Piper otherwise, so computers with weak graphics (e.g. Intel UHD) get natural voices instead of the robotic system ones. System voices are the last resort when natural voices fail entirely (e.g. offline before the download).
- Voice lists for Piper in the popup, the player and the welcome page; the popup shows which engine and voice are speaking.
- If WebGPU fails to start, Spokify falls back to Piper instead of the slow CPU build of Kokoro.
- Pages made of repeated entries (GitHub releases, blog indexes, forum threads) are read from the first entry; before, only the longest entry was read (on a releases page, often an old version).
- Collapsed sections (closed `<details>`) aren't read.
- **Fixed extension id** (`llacpmmoocpaoaijceajaknlbdedennp`): loading a new version's folder, or replacing the files and pressing reload, keeps the downloaded voices. (Removing the extension still deletes them; that's browser policy.) This version itself has a new id, so its voices download once more.

## 0.3.2

- Player: a **jump to highlight** button (amber target) appears while the sentence being read is off-screen; it scrolls back to it and turns auto-scroll back on.
- Player: a **voice** button opens the voice list. It shows the natural voices, or the system voices when Lite mode is speaking. The new voice takes over from the next sentence.

## 0.3.1

- Lite mode: the chosen system voice is used. On Windows the voice list can load late, especially in the hidden audio page, and Spokify silently fell back to the default voice (Microsoft David). It now waits up to 5 seconds for the list and matches voices by name as well as id.
- The popup shows the voice actually speaking ("Lite · Microsoft Zira"), and Diagnostics lists the voices the audio page can use.
- Microsoft's "Online (Natural)" voices (Aria, Jenny, Guy… available in Microsoft Edge) are listed first and preferred by default; local voices next, then network voices.

## 0.3.0

- Google Docs: press Read on a Docs tab. The document opens in a Spokify reader tab next to it (Docs draws its editor on a canvas, which extensions can't read), with its own formatting, highlighting, the player and resume. Comments and footnote markers aren't read. Clear messages when you're signed out, can't open the document, or the owner turned off downloading.
- Weak graphics (e.g. Intel UHD integrated GPUs): Auto now times the GPU when the voice loads. If it can't keep up (below 1.3× real time) Spokify frees the GPU model and uses Lite voices, and the popup explains why. Pick a Natural engine to force it; choose Auto again to re-test.
- Lighter GPU work: text is spoken in shorter pieces (160 characters, split at commas), and the engine runs one request at a time. Long GPU jobs on weak GPUs could make Windows reset the graphics driver and close other apps.
- PDFs: sentences that continue on the next page are read as one sentence; page numbers and running headers/footers are skipped.
- Read no longer waits forever on a page that doesn't respond: it reports it after 15 seconds.

## 0.2.1

- Fixed: the natural voice sounded robotic, sharp and unintelligible. The default engine (WebGPU fp16) produced garbled audio in every browser; the default is now WebGPU fp32 (~330 MB download). Saved fp16 choices switch to Auto, and the old fp16 model is removed from the cache.
- Tests: a new check compares the default voice with the CPU engine's rendering, so garbled output fails the build.

## 0.2.0

- Renamed to Spokify (was TTS Reader).
- Lite mode: the browser's built-in voices for machines without WebGPU ("Auto" picks it automatically), with word highlighting from boundary events.
- PDFs: Read on a PDF tab (or right-click a PDF link → Read PDF aloud) opens a built-in pdf.js viewer with the same highlighting and player. Line, paragraph and two-column breaks are rebuilt from the page layout; page numbers are skipped.
- Media keys and OS media controls (play/pause/next/previous).
- Resume where you left off: each page remembers its position; the player offers "Restart".
- Welcome page on install: downloads the voice with progress, voice preview, shortcut list.
- Settings sync across browsers signed in to the same account.
- Articles stop before trailing "See also / References / External links" sections.

## 0.1.0

- MVP: local Kokoro voices (WebGPU), sentence and word read-along highlighting, background play, floating player, speeds up to 3×, shortcuts, context menu.
