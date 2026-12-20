export type FinalChange = {
  chapterId: string;
  title: string;
  line: number;
  before: string;
  after: string;
  reason: string;
  origin: "fact" | "ai" | "expand" | "confirm";
};
export type ReviewCriterion = {
  id: string;
  name: string;
  criterion: string;
  points: number;
  titles: string[];
  evidence: string[];
  inputKey: string;
};
export type FinalPlan = {
  key: string;
  criteria: ReviewCriterion[];
  confirmations: FinalChange[];
  changes: FinalChange[];
};
export type TrialFinding = {
  id: string;
  status: "covered" | "partial" | "missing" | "unverified";
  score: number | null;
  quote: string;
  gap: string;
  impact?: string;
  changes: FinalChange[];
};
export type WordQuality = {
  tables: number;
  images: number;
  pages: number | null;
  issues: string[];
};
