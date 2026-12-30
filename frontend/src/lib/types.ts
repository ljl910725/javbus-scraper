export interface User {
  id: number;
  username: string;
  email: string;
  created_at?: string;
}

export interface ConfigResponse {
  base_url: string;
  proxy_enabled: boolean;
  cover_dir: string;
  p115_configured: boolean;
  cd2_configured: boolean;
  push_backend: string;
  results_page_size: number;
}

export interface PushFolderInfo {
  id: string;
  name: string;
  path: string;
  valid: boolean;
  message: string;
}

export interface PushStatusResponse {
  backend: string;
  ready: boolean;
  configured: boolean;
  host: string;
  offline_folder: string;
  push_folders: PushFolderInfo[];
  user_name: string;
  message: string;
  p115_ready: boolean;
  p115_user_name: string;
  p115_folder_cid: string;
  p115_folder_path: string;
}

export interface DashboardSummary {
  library_videos: number;
  library_codes: number;
  library_bytes: number;
  library_duplicates: number;
  push_total: number;
  push_success: number;
  push_failed: number;
  ignored_pending: number;
  recent_jobs: number;
}

export interface MagnetLink {
  title: string;
  link: string;
  size: string;
  date: string;
  is_hd: boolean;
  is_uhd: boolean;
  has_subtitle: boolean;
  site: string;
}

export interface MovieInfo {
  code: string;
  title: string;
  actresses: string[];
  cover_url: string;
  cover_path?: string | null;
  release_date: string;
  runtime: string;
  director: string;
  studio: string;
  label: string;
  genres: string[];
  preview_images: string[];
  magnets: MagnetLink[];
  source_url: string;
}

export interface SearchListItem {
  code: string;
  title: string;
  cover_url: string;
  source_url: string;
  release_date: string;
  has_hd: boolean;
  has_ultra: boolean;
  has_subtitle: boolean;
  best_magnet_link?: string;
  best_magnet_title?: string;
  best_magnet_size?: string;
}

export interface BatchError {
  code: string;
  message: string;
}

export interface PushItemResult {
  link: string;
  success: boolean;
  message: string;
  task_name: string;
  backend: string;
}

export interface PushResponse {
  success: boolean;
  message: string;
  backend: string;
  results: PushItemResult[];
}

export interface PushHistoryItem {
  id: number;
  code: string;
  magnet_link: string;
  magnet_title: string;
  backend: string;
  folder_id: string;
  folder_name: string;
  folder_path: string;
  success: boolean;
  message: string;
  created_at: string;
}

export interface PushHistoryResponse {
  items: PushHistoryItem[];
  total: number;
}

export interface PushEntry {
  code: string;
  link: string;
  title: string;
  size: string;
}

export interface LibraryFile {
  name: string;
  path: string;
  root: string;
  size: number;
}

export interface LibraryGroup {
  code: string;
  part?: string;
  files: LibraryFile[];
  links: string[];
  codes?: string[];
  incoming?: PushEntry[];
}

export interface LibraryOverview {
  paths: { path: string; count: number }[];
  daily: { at?: string; added?: number; removed?: number };
  duplicates: LibraryGroup[];
}

export interface PushExistDecision {
  cancelled: boolean;
  skipGroups: LibraryGroup[];
  deleteGroups: LibraryGroup[];
  keepGroups: LibraryGroup[];
  groups: LibraryGroup[];
}

export interface SubtitleItem {
  provider: string;
  sub_id: string;
  rev_id: string;
  language: string;
  language_code: string;
  title: string;
  uploader: string;
  downloads: number;
  detail_url: string;
}

export interface SubtitleBrowseFile {
  name: string;
  path: string;
  parent_dir: string;
  is_video: boolean;
  size: string;
  mtime: string;
}

export interface SubtitleBrowseResponse {
  current_path: string;
  parent_path: string | null;
  folders: { name: string; path: string }[];
  files: SubtitleBrowseFile[];
  selectable: boolean;
}

export interface P115MagnetFile {
  index: number;
  path: string;
  size: number;
  wanted: boolean;
}

export interface P115MagnetParseResponse {
  magnet: string;
  info_hash: string;
  name: string;
  files: P115MagnetFile[];
  parsed: boolean;
  selectable: boolean;
  message: string;
  folder_cid: string;
  folder_path: string;
}

export interface MissingSubItem {
  code: string;
  part: string;
  name: string;
  path: string;
  parent_dir: string;
  size: string;
  mtime: string;
  nfo_path: string;
  title: string;
  plot: string;
  date: string;
  studio: string;
  actors: string[];
  images: string[];
}

export interface IgnoredMissingSubItem {
  id: number;
  path: string;
  name: string;
  code: string;
  part: string;
  title: string;
  size: string;
  parent_dir: string;
  status: string;
  magnet_link: string;
  magnet_title: string;
  message: string;
  last_checked_at: string;
  replaced_at: string;
  created_at: string;
}

export interface NosubReplaceItem {
  id: number;
  status: string;
  code: string;
  name: string;
  path: string;
  message: string;
  magnet_title: string;
  created_at: string;
}

export interface NosubReplaceJob {
  id: number;
  status: string;
  folders: string[];
  scanned: number;
  videos: number;
  total: number;
  replaced_count: number;
  not_found_count: number;
  push_failed_count: number;
  error_count: number;
  message: string;
  started_at: string;
  finished_at: string;
  items: NosubReplaceItem[];
}

export interface DuplicateGroup {
  code: string;
  part: string;
  count: number;
  files: {
    code: string;
    part: string;
    name: string;
    path: string;
    parent_dir: string;
    size: string;
    mtime: string;
  }[];
}

export interface DuplicateScanResult {
  groups: DuplicateGroup[];
  scanned: number;
  videos: number;
  duplicate_codes: number;
  duplicate_files: number;
  truncated: boolean;
}

export interface CleanupResult {
  scanned: number;
  matched?: number;
  deleted_files?: number;
  empty_dir_count?: number;
  deleted_dirs?: number;
  bytes?: number;
  counts?: Record<string, number>;
  extra_exts?: string[];
  sample_truncated?: boolean;
  truncated?: boolean;
  failed_count?: number;
  failed?: { path: string; message?: string }[];
  files?: { name: string; path: string; size?: number | string; reason?: string }[];
  empty_dirs?: { name?: string; path: string }[];
}

export interface UserSettings {
  push_backend: string;
  cd2_host: string;
  cd2_auth_mode: string;
  cd2_username: string;
  cd2_password: string;
  cd2_token: string;
  cd2_offline_folder: string;
  cd2_push_folders: { id: string; name: string; path: string }[];
  p115_cookie: string;
  p115_folder_cid: string;
  p115_folder_path: string;
  proxy_enabled: boolean;
  http_proxy: string;
  https_proxy: string;
  translate_engine: string;
  translate_target_lang: string;
  ai_translate_base_url: string;
  ai_translate_api_key: string;
  ai_translate_model: string;
  results_page_size: number;
  subtitle_save_dir: string;
  cleanup_delete_html: boolean;
  cleanup_delete_txt: boolean;
  cleanup_delete_small_video: boolean;
  cleanup_small_video_mb: number;
  cleanup_extra_exts: string;
  library_paths: string[];
  library_daily: { at?: string; added?: number; removed?: number };
}

export type PageRoute =
  | "search"
  | "push"
  | "history"
  | "nosub"
  | "library"
  | "duplicates"
  | "cleanup"
  | "settings";

export interface GalleryImage {
  src: string;
  alt: string;
  label?: string;
}
