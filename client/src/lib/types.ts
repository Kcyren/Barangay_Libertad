export type RoleName = 'super_admin' | 'barangay_admin' | 'secretary' | 'treasurer' | 'sk_admin' | 'health_admin' | 'tanod_admin' | 'vawc_desk';
export type UserStatus = 'pending' | 'verified' | 'rejected' | 'suspended';

export const ROLE_LABELS: Record<RoleName, string> = {
  super_admin: 'System Administrator',
  barangay_admin: 'Punong Barangay',
  secretary: 'Barangay Secretary',
  treasurer: 'Barangay Treasurer',
  sk_admin: 'SK Admin',
  health_admin: 'Health Center Admin',
  tanod_admin: 'Tanod Admin',
  vawc_desk: 'VAWC desk',
};

/** Role names in Filipino, for when the site is in Filipino. */
export const ROLE_LABELS_FIL: Record<RoleName, string> = {
  super_admin: 'Tagapamahala ng sistema',
  barangay_admin: 'Punong Barangay',
  secretary: 'Kalihim ng Barangay',
  treasurer: 'Ingat-yaman ng Barangay',
  sk_admin: 'Sangguniang Kabataan',
  health_admin: 'Health center',
  tanod_admin: 'Punong Tanod',
  vawc_desk: 'VAWC desk',
};

export interface Preferences {
  email_notifications?: boolean;
  text_size: 'normal' | 'large' | 'xlarge';
  high_contrast: boolean;
  data_saver: boolean;
  language: 'en' | 'fil';
}

export interface OfficeRef {
  id: string;
  name: string;
  slug: string;
}

export interface Me {
  user: { id: string; email: string };
  profile: {
    id: string;
    email: string;
    full_name: string;
    birthdate: string;
    sex: 'male' | 'female' | null;
    address: string;
    phone: string | null;
    status: UserStatus;
    status_reason: string | null;
    guardian_name: string | null;
    verified_at: string | null;
    parent_claimed: boolean;
    is_parent_guardian: boolean;
    purok_id: string | null;
    purok: { id: string; name: string } | null;
  } | null;
  /** Office login: not a resident, no personal details. */
  office_account?: boolean;
  roles: RoleName[];
  managedOffices: OfficeRef[];
  memberOffices: OfficeRef[];
  preferences: Preferences | null;
  verification: {
    id: string;
    status: 'pending' | 'approved' | 'rejected';
    reason: string | null;
    id_type: string;
    created_at: string;
  } | null;
  programs: { beneficiary_no: string | null; assistance_programs: { name: string; slug: string } | null }[];
}

export interface Bootstrap {
  settings: {
    barangay_name: string;
    municipality: string | null;
    province: string | null;
    punong_barangay_name: string | null;
    office_hotline: string | null;
    office_hours: string | null;
    min_signup_age: number;
    minor_signup_age: number | null;
    privacy_notice_version: string;
    community_rules_version: string;
    youth_min_age: number;
    youth_max_age: number;
    senior_age: number;
    hotlines: { name: string; number: string }[] | null;
  };
  feeds: { id: string; name: string; slug: string; is_barangay_wide: boolean }[];
  programs: { id: string; name: string; short_name: string | null }[];
  puroks: { id: string; name: string }[];
  features?: Record<string, boolean>;
  offices: (OfficeRef & { description: string | null; hotline: string | null; office_hours: string | null })[];
}

export interface Official {
  id: string;
  display_name: string;
  position_title: string;
  committee: string | null;
  photo_url: string | null;
  sort_order: number;
  term_start: string | null;
  term_end: string | null;
  is_current?: boolean;
  can_contact?: boolean;
}

export type PostCategory = 'announcement' | 'event' | 'advisory' | 'emergency';
export type PostAudience = 'public' | 'residents' | 'officials' | 'youth' | 'parents' | 'seniors' | 'purok' | 'program';

export const CATEGORY_LABELS: Record<PostCategory, string> = {
  announcement: 'Announcement',
  event: 'Event',
  advisory: 'Advisory',
  emergency: 'Emergency',
};

export interface Attachment {
  id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  url: string | null;
}

export interface Post {
  id: string;
  feed: { id: string; slug: string; name: string } | null;
  title: string;
  body: string;
  category: PostCategory;
  audience: PostAudience;
  audience_purok_id: string | null;
  audience_program_id: string | null;
  audience_label: string | null;
  for_all_barangay: boolean;
  is_pinned: boolean;
  is_emergency: boolean;
  comments_enabled: boolean;
  publish_at: string;
  expires_at: string | null;
  edited_at: string | null;
  comment_count: number;
  attachments: Attachment[];
  can_manage: boolean;
  author_name?: string | null;
  state?: 'live' | 'scheduled' | 'expired' | 'removed';
  deleted_at?: string | null;
  delete_reason?: string | null;
}

export interface Comment {
  id: string;
  body: string;
  created_at: string;
  author_name: string;
  is_mine: boolean;
  can_delete: boolean;
}

export interface ChatSummary {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  mode: 'open' | 'admins_only';
  role: 'member' | 'moderator';
  unread: number;
  last_message_at: string | null;
  notifications_muted: boolean;
}

export interface ChatMessage {
  id: string;
  sender_id: string | null;
  sender_name: string;
  body: string;
  deleted: boolean;
  attachment: { name: string | null; mime: string | null; size: number | null; url: string | null } | null;
  mentions_me: boolean;
  pinned: boolean;
  created_at: string;
  is_mine: boolean;
  can_delete: boolean;
}

export interface ChatDetail {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  mode: 'open' | 'admins_only';
  slow_mode_seconds: number;
  role: 'member' | 'moderator';
  can_manage: boolean;
  can_send: boolean;
  muted_until: string | null;
  notifications_muted: boolean;
  pinned: ChatMessage[];
}

export interface ChatMember {
  user_id: string;
  name: string;
  role: 'member' | 'moderator';
  added_by_hand: boolean;
  assigned_moderator: boolean;
  muted_until: string | null;
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string | null;
  reference_id: string | null;
  is_read: boolean;
  created_at: string;
}

export interface ActiveAlerts {
  alerts: { id: string; title: string; body: string; publish_at: string; expires_at: string | null }[];
  calamity: {
    id: string;
    type: string;
    title: string;
    started_at: string;
    can_view_board: boolean;
    my_checkin: { status: 'safe' | 'need_help'; note: string | null; location: string | null; evacuation_center: string | null; updated_at: string } | null;
  } | null;
}
