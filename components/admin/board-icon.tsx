const paths = {
  requests:
    "M8 5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2 M9 2h6a1 1 0 0 1 1 1v3H8V3a1 1 0 0 1 1-1Z M8 11h8m-8 5h5",
  search: "M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5",
  trash: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7",
  sales: "M3 3v18h18M8 16v-5m5 5V6m5 10v-3",
  check: "M5 12l4 4L19 6",
  copy: "M9 8h11v13H9zM15 5V3H4v13h2",
  calendar: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm2-3v6m10-6v6M3 11h18",
  person: "M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21a8 7 0 0 1 16 0",
  right: "m9 6 6 6-6 6",
  sort: "M8 4v16m0-16L4 8m4-4 4 4M16 20V4m0 16-4-4m4 4 4-4",
  refresh: "M20 8A9 9 0 1 0 21 15M20 3v6h-6",
  grid: "M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z",
};
export function BoardIcon({ name, size = 16 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
