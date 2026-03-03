this is a design document for the contract editor page. use the color scheme and other styling guidlines that you use in the overall project.

For the base editor, we want to mimic as much of the google docs UX as possible. the idea is that this will allow customers to feel more familiar with the product and we wouldn't have to introduce new user experiences.

At a base level - the doc editor should look like the following - ![base editor](image.png)
Keep in mind the following few items i've called out as important and if there are anything i've miseed after you've carefully analysed the document - please let me know. but here are the important ones. (the ones we don't have functionality like version history, email etc, add them but also grey them out. and make a note of it on the backlog after we implement everything)

- Page format that is A4 and maintains sizability throughout different web browswer sizes and is also mobile friendly.
- Scales + margin on the sides that allows users to figure out when and where the text start
- Task bar with a focus on the right icons (familiarity) and placement
  - file ![alt text](image-4.png)
  - edit ![alt text](image-5.png)
  - view ![alt text](image-6.png)
  - tools ![alt text](image-7.png) - you can ignore
    this for now and put it in backlog
  - the other parts of the task bar include - version history, comments, and your logo.

this is how an empty comments section - ![empty comments](image-1.png)

this is what adding a comment - ![comment add](image-2.png)

this is how comments in comment section - ![comments section](image-3.png)

this is what the editing tool bar looks like - ![editing toolbar](image-8.png)

⏺ All the decisions are in. Here's the complete picture:

---

Editor Redesign — Full Plan

Final layout

┌────────────────────────────────────────────────────────────────────────┐  
 │ Pact › [Contract Title — inline editable] [Comments] [Editing▾] [●] │ ← h-14 header  
 ├────────────────────────────────────────────────────────────────────────┤  
 │ File Edit View Insert Format │ ← menu bar  
 ├────────────────────────────────────────────────────────────────────────┤  
 │ ↩ ↪ │ Normal ▾ │ 11 ▾ │ B I U S │ A· ✏· │ 🔗 │ ≡ ≡ ≡ │ • ¶ Import Export │ ← toolbar  
 ├────────────────────────────────────────────────────────────────────────┤  
 │ ┆«────────────────────────»┆ ruler (toggleable) │  
 ├─────────────────────────────────┬──────────────────────────────────────┤  
 │ [warm canvas] │ Comments [toggleable] │  
 │ ┌───────────────────────┐ │ ───────────────────────────────── │  
 │ │ A4 white surface │ │ All comments │ For you │  
 │ │ 794px, Lora serif │ │ │  
 │ │ 1-inch margins │ │ No comments yet. │  
 │ └───────────────────────┘ │ Start a discussion ↓ │  
 │ │ + Add comment│  
 └─────────────────────────────────┴──────────────────────────────────────┘

New components to build

┌───────────────────┬───────────────────────────────────────────────────────────────────┐  
 │ Component │ What it does │  
 ├───────────────────┼───────────────────────────────────────────────────────────────────┤  
 │ EditorMenuBar │ File/Edit/View/Insert/Format dropdowns with keyboard shortcuts │  
 ├───────────────────┼───────────────────────────────────────────────────────────────────┤  
 │ EditorRuler │ Simple horizontal ruler with margin indicators (toggleable) │  
 ├───────────────────┼───────────────────────────────────────────────────────────────────┤  
 │ CommentsPanel │ Right panel chrome — All/For you tabs, empty state (Phase 2 data) │  
 ├───────────────────┼───────────────────────────────────────────────────────────────────┤  
 │ InlineTitleEditor │ Click-to-edit title, PATCH on blur │  
 ├───────────────────┼───────────────────────────────────────────────────────────────────┤  
 │ FindReplaceBar │ Slide-down bar triggered by Edit → Find & Replace │  
 └───────────────────┴───────────────────────────────────────────────────────────────────┘

Toolbar additions

Underline, font size dropdown (Normal/H1/H2/H3), text color, highlight color, text
alignment (L/C/R/J), link insertion — using these free Tiptap extensions:
@tiptap/extension-underline, @tiptap/extension-text-align, @tiptap/extension-color,
@tiptap/extension-highlight, @tiptap/extension-link, @tiptap/extension-table suite,
@tiptap/extension-search-and-replace.

Document surface change

Current: 680px, no A4 proportions. New: 794px wide (A4 at 96dpi), 96px vertical padding
(1-inch margins), min-height of A4 page. No height clipping — scrollable as content grows.

What goes to backlog

- Version history
- Page setup
- Suggesting mode (Tiptap tracks-changes wiring)
- Viewing mode
- Image insertion
- Tools menu
- Zoom control
- Find & Replace (one flag here: I'll use @tiptap/extension-search-and-replace which is
  free — but if you'd prefer to just show "use ⌘F" and skip the custom bar, say so)
