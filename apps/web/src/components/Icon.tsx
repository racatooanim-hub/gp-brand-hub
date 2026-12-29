const paths: Record<string,string> = {
  moveX:"M2 12h20 M7 7l-5 5 5 5 M17 7l5 5-5 5",
  moveY:"M12 2v20 M7 7l5-5 5 5 M7 17l5 5 5-5",
  scale:"M4 20 20 4 M4 13v7h7 M13 4h7v7",
  rotate:"M4 10a8.5 8.5 0 1 1 1 7 M4 4v6h6",
  opacity:"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z M12 3v18 M9 4v16 M6 6v12",
  duration:"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z M12 7v5l4 2",
  brand:"M12 2 2 7.5 12 13 22 7.5Z M2 12l10 5.5L22 12 M2 16.5l10 5.5 10-5.5",
  pipeline:"M9 5H5a2 2 0 0 0-2 2v13h17V7a2 2 0 0 0-2-2h-3 M9 3h6v4H9Z M7 13l3 3 6-6",
  assets:"M3 3h18v18H3Z M3 17l6-6 5 5 3-3 4 4 M17 8a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
  prompts:"M4 5l7 7-7 7 M13 19h8",
  studio:"M3 21l1-5L18 2l4 4L8 20Z M15 5l4 4 M13 21h8",
  templates:"M3 3h7v10H3z M14 3h7v6h-7z M3 17h7v4H3z M14 13h7v8h-7z",
  users:"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M22 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75",
  copy:"M8 8h13v13H8Z M4 16H3V3h13v1",
  trash:"M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7",
  undo:"M8 4 3 9l5 5 M4 9h11a5 5 0 0 1 0 10h-4",
  redo:"M16 4l5 5-5 5 M20 9H9a5 5 0 0 0 0 10h4",
  guides:"M6 2v20 M18 2v20 M2 6h20 M2 18h20",
  grid:"M3 3h18v18H3Z M9 3v18 M15 3v18 M3 9h18 M3 15h18",
  export:"M12 3v12 M7 10l5 5 5-5 M3 15v6h18v-6",
  preview:"M2 12Q12 -3 22 12Q12 27 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  archive:"M3 4h18v4H3Z M5 8v12h14V8 M10 12h4",
};
export function Icon({name}:{name:string}) {
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}
