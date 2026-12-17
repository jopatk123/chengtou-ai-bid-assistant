export type SectionAssistRequest = {
  bodyId: string;
  reviewKey: string;
  settingsRevision: string;
} & (
  | { mode: "review" }
  | { mode: "rewrite"; start: number; end: number; instruction: string }
);

export type ScoreFinding = {
  index: number;
  status: "covered" | "partial" | "missing";
  quote: string;
  gap: string;
  supplement: string;
};
export type SectionAssistResult =
  | { mode: "review"; items: ScoreFinding[] }
  | { mode: "rewrite"; replacement: string };
