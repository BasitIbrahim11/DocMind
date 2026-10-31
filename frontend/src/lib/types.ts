export interface User { id: number; email: string; name: string; role: "admin" | "user"; created_at: number; totp_enabled: boolean }
export interface Me { user: User; csrf: string; recovery_codes_left: number }

export interface DocMeta {
  id: string; name: string; status: "processing" | "ready" | "error"; stage: string; progress: number; num_pages: number;
  size: number; created: string; error: string | null; enriching: boolean;
  stats?: { chunks: number; tables: number; figures: number; text_blocks: number; indexed_pages: number };
}
export interface PendingUpload { tmp: string; name: string; size: number; pct: number; error?: string }
export type DocRow = (DocMeta | (Omit<DocMeta, "status"> & { status: "uploading"; pct: number })) & { id: string };

export interface Prefs {
  landing: string; doc_view: "grid" | "list"; language: string; theme: "light" | "dark"; show_activity: boolean; remember_selection: boolean;
  links_new_tab: boolean; ai_summaries: boolean; followups: boolean; visual_ai: boolean; auto_detect: boolean;
  citation_style: "inline" | "footnote" | "hidden"; answer_mode: "concise" | "balanced" | "analytical"; detail: 0 | 1 | 2;
  store_history: boolean; save_chat: boolean; previews: boolean; auto_delete_days: number; accent: string; density: "compact" | "default" | "comfortable";
  n_analysis: boolean; n_extraction: boolean; n_digest: boolean; n_security: boolean; n_product: boolean;
}

export interface ActivityEvent { id: number | string; kind: string; title: string; detail: string; ts: number }
export interface Dashboard {
  total: Record<"documents" | "pages" | "tables" | "figures", number>; week: Record<"documents" | "pages" | "tables" | "figures", number>;
  series: Record<"documents" | "pages" | "tables" | "figures", number[]>; types: Record<string, number>;
  page_buckets: { label: string; count: number }[]; content: { pages: number; tables: number; figures: number };
  storage: { used: number; quota: number }; events: ActivityEvent[];
}

export interface ModelInfo {
  available: boolean; mode: "local" | "remote"; model: string; vision: boolean;
  state?: "idle" | "loading" | "ready" | "error"; quantization?: string | null; device?: string | null; error?: string | null;
}
export interface Status {
  llm: ModelInfo; ocr: string; vector_backend: string; embeddings: string; max_upload_mb: number;
  vram: { used_mb: number; total_mb: number; process_mb: number; gpu: string | null } | null;
}

export interface Source { doc_id: string; doc_name: string; page: number; kind: string; snippet: string; score: number; bbox: number[] | null; side?: "A" | "B" }
export interface AskResult {
  answer: string; basis?: "stated" | "inferred" | "general_knowledge" | "not_in_document"; grounded?: boolean; confidence?: number;
  reasoning?: string[]; sources?: Source[]; calculation?: { expression: string; result: number } | null; follow_ups?: string[];
  mode?: string; comparison?: { aspect: string; a: string; b: string; verdict: string }[];
}
export type Msg = ({ role: "q"; text: string } | ({ role: "a"; error?: boolean } & AskResult));

export interface Overview {
  status: string; document_type: string; summary: string | null; summary_method: string; key_entities: string[];
  key_metrics: { name: string; value: string; page: number }[]; topics: string[]; outline: { page: number; title: string }[];
  page_summaries: Record<string, string>; stats: { words: number; read_minutes: number; pages: number; tables: number; figures: number };
  key_findings: string[]; risks: string[]; opportunities: string[]; recommendations: string[]; suggested_questions: string[]; reasoning: string[];
}

export interface FigureAnalysis {
  method: "vlm" | "basic"; type?: string; title?: string; description?: string; reasoning?: string[]; relevance?: string; anomalies?: string[];
  trend?: string; key_insights?: string[]; series?: { name: string; points: { label: string; value: number }[] }[]; ocr_text?: string; summary?: string;
}
export interface Figure { page: number; index: number; bbox: number[]; caption: string; vector: boolean; analysis: FigureAnalysis | null }

export interface ExtractResult {
  data: Record<string, unknown>; valid: boolean; errors: string[]; method: "llm" | "heuristic"; template: string; reasoning: string[];
  document_type?: string | null; field_confidence: Record<string, number>; field_pages: Record<string, number>; notes?: string; error?: string;
}
export interface Template { key: string; label: string; fields: string }

export interface DiffPage { a_page: number | null; b_page: number | null; similarity: number; added: string[]; removed: string[]; changed?: boolean }
export interface CompareResult { similarity: number; pages: DiffPage[]; changed_pages: number; summary: string | null }

export interface SearchHit { doc_id: string; doc_name: string; page: number; kind: string; section: string; snippet: string; relevance: number; bbox: number[] | null; terms: string[] }

export interface PrivacyItem { kind: string; label: string; severity: "high" | "medium" | "low"; preview: string; pages: number[]; count: number }
export interface PrivacyResult { items: PrivacyItem[]; total: number; by_kind: Record<string, number>; risk_score: number; risk: "none" | "low" | "medium" | "high"; model_assisted: boolean; pages: number }

export interface SessionInfo { id: string; created_at: number; last_seen: number; ip: string; ua: string; current?: boolean }
export interface AuditEntry { event: string; ip: string; ts: number }

export interface AdminSettings {
  llm_base_url: string; llm_model: string; llm_api_key_set: boolean; llm_vision: boolean; llm_disable: boolean; min_evidence: number;
  max_upload_mb: number; max_image_tokens: number; ocr_engine: string; model: ModelInfo; embeddings: string; data_dir: string;
  engine: { state: string; model: string; quantization: string | null; device: string | null; error: string | null; supported: boolean;
    vram: { used_mb: number; total_mb: number; process_mb: number; gpu: string | null }; stats: { requests: number; tokens: number; seconds: number; last_tps: number } };
}

export type Verdict = "supported" | "partially_supported" | "contradicted" | "not_found";
export interface ClaimResult { claim: string; verdict: Verdict; explanation: string; quotes: string[]; method: "ai" | "heuristic"; sources: Source[] }
export interface VerifyResult { results: ClaimResult[]; summary: Record<Verdict, number>; checked: number }

export interface TimelineEvent { date: string; precision: "day" | "month" | "year"; title: string; detail: string; category: string; page: number; doc_id: string; doc_name: string }
export interface TimelineResult { events: TimelineEvent[]; method: "ai" | "regex" }
