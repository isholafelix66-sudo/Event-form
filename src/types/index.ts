export type QuestionType =
  | 'short_answer'
  | 'paragraph'
  | 'email'
  | 'phone'
  | 'number'
  | 'multiple_choice'
  | 'checkboxes'
  | 'dropdown'
  | 'date'
  | 'yes_no'
  | 'section_header'
  | 'image_upload';

export interface Question {
  id: string;
  type: QuestionType;
  title: string;
  description?: string;
  required: boolean;
  options?: string[];
  placeholder?: string;
  systemRole?: 'full_name' | 'email' | 'phone' | 'category';
}

export type FormStatus = 'draft' | 'published' | 'closed' | 'archived';

export interface EventForm {
  id: string;
  slug: string;
  title: string;
  description: string;
  status: FormStatus;
  eventDate?: string;
  eventLocation?: string;
  coverImage?: string;
  themeColor: string;
  accentColor: string;
  fontFamily?: string;
  confirmationMessage?: string;
  whatsappLink?: string;
  questions: Question[];
  ownerId: string;
  ownerEmail?: string;
  createdAt: string;
  updatedAt: string;
  responseCount?: number;
  maxAttendees?: number;
}

export type ResponseStatus = 'confirmed' | 'pending' | 'attended' | 'cancelled';

export interface FormResponse {
  id: string;
  formId: string;
  formTitle: string;
  formSlug: string;
  ownerId?: string;
  ownerEmail?: string;
  reference: string;
  fullName: string;
  email: string;
  phone?: string;
  answers: Record<string, any>;
  checkedIn: boolean;
  checkedInAt?: string;
  checkedInBy?: string;
  agentId?: string;
  agentName?: string;
  status: ResponseStatus;
  parent_registration_id?: string;
  createdAt: string;
}

export interface PassLookup {
  reference: string;
  responseId: string;
  formId: string;
  formSlug: string;
  formTitle: string;
  ownerId: string;
  fullName: string;
  parent_registration_id?: string | null;
  childReferences?: string[];
  status: ResponseStatus;
  checkedIn: boolean;
  createdAt: string;
}

export type UserRole = 'super_admin' | 'admin' | 'agent' | 'event_officer' | 'checkin_officer';

export interface CurrentUser {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  photoURL?: string;
}

export interface UserAccount {
  uid: string;
  email: string;
  displayName?: string;
  organizationName?: string;
  photoURL?: string;
  status: 'active' | 'suspended';
  role?: 'user' | 'universal_admin';
  authProvider?: 'google' | 'email' | 'google+email';
  emailVerified?: boolean;
  emailVerificationOverriddenByAdmin?: boolean;
  hasPassword?: boolean;
  credentialLabel?: string;
  smtpConfigured?: boolean;
  smtpEmail?: string;
  lockEnabled?: boolean;
  lockPinHash?: string | null;
  lockAutoMinutes?: number;
  requiresReactivation?: boolean;
  restoredFromArchiveAt?: string;
  loginCount?: number;
  lastLoginProvider?: string;
  createdAt: string;
  lastLogin?: string;
  updatedAt?: string;
}

export interface AccountAppeal {
  id: string;
  email: string;
  name?: string;
  uid?: string;
  message: string;
  status: 'pending' | 'reviewed' | 'resolved';
  submittedAt: string;
  reviewedAt?: string;
  resolvedAt?: string;
  adminNotes?: string;
}

export type ArchiveDeletionSource = 'universal_admin' | 'account_owner';

export interface ArchivedFormItem {
  form: EventForm;
  responses: FormResponse[];
  responseCount: number;
  archivedAt: string;
  deletionSource: ArchiveDeletionSource;
  deletedByUid?: string;
  deletedByEmail?: string;
  ownerUid: string;
  ownerEmail?: string;
  ownerName?: string;
}

export interface ArchivedUserItem {
  user: UserAccount;
  archivedAt: string;
  deletionSource: ArchiveDeletionSource;
  deletedByUid?: string;
  deletedByEmail?: string;
  archivedForms: EventForm[];
  archivedResponses: FormResponse[];
  smtpSnapshot?: {
    host?: string;
    port?: number;
    user?: string;
    fromName?: string;
    fromEmail?: string;
    enabled?: boolean;
    hasPassword?: boolean;
  } | null;
  emailLogsCount: number;
}

export interface AdminUserSmtpCredentials {
  configured: boolean;
  enabled: boolean;
  host: string;
  port: number;
  user: string;
  password: string | null;
  fromName: string;
  fromEmail: string;
  updatedAt?: string;
}

export interface AdminUserCredentialsBundle {
  uid: string;
  email?: string;
  hasPassword: boolean;
  password: string | null;
  authProvider?: string;
  emailVerified?: boolean;
  credentialLabel?: string;
  lockEnabled?: boolean;
  smtp?: AdminUserSmtpCredentials;
}

export interface AdminVaultEntry {
  uid: string;
  email: string;
  displayName?: string;
  authProvider?: string;
  emailVerified?: boolean;
  status: 'active' | 'suspended';
  hasPassword: boolean;
  registrationPassword: string | null;
  livePassword: string | null;
  isResetLive: boolean;
  passwordUpdatedAt?: string;
  passwordUpdatedReason?: 'registration' | 'reset' | 'admin_reset' | 'signin' | 'reactivation';
  passwordResetCount?: number;
  lockEnabled?: boolean;
  lockPinHash?: string | null;
  lockAutoMinutes?: number;
  lockUpdatedAt?: string;
  createdAt?: string;
  lastLogin?: string;
}

export interface ActivityLogEntry {
  id: string;
  ownerId?: string;
  actorUid?: string;
  actorEmail?: string;
  actorName?: string;
  action: string;
  category: 'auth' | 'form' | 'registration' | 'checkin' | 'email' | 'security' | 'support' | 'volunteer';
  details: string;
  authProvider?: string;
  targetId?: string;
  timestamp: string;
}

export interface WebsiteVisitEntry {
  id: string;
  sessionId: string;
  path: string;
  routeType: 'home' | 'auth' | 'public_form' | 'volunteer_form' | 'portal' | 'helpdesk' | 'dashboard' | 'admin';
  eventSlug?: string;
  visitorType: 'guest' | 'authenticated';
  userUid?: string;
  userEmail?: string;
  deviceType: 'mobile' | 'tablet' | 'desktop';
  timestamp: string;
}

export type EmailDeliveryStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'SENT'
  | 'FAILED'
  | 'PARTIALLY SENT'
  | 'sent'
  | 'failed'
  | 'queued'
  | 'simulated';

export interface EmailLog {
  id: string;
  ownerId?: string;
  subject: string;
  recipientsCount: number;
  successCount?: number;
  failedCount?: number;
  formId?: string;
  formTitle?: string;
  status: EmailDeliveryStatus;
  recipientType: 'all' | 'form_specific' | 'unattended' | 'single';
  recipientEmail?: string;
  acceptedRecipients?: string[];
  rejectedRecipients?: string[];
  messageId?: string;
  smtpResponse?: string;
  errorMessage?: string;
  acceptanceNote?: string;
  queueId?: string;
  attempts?: number;
  sentAt?: string;
  updatedAt?: string;
  timestamp: string;
  sender: string;
}

export interface SMTPSettings {
  host: string;
  port: number;
  user: string;
  pass: string;
  fromName: string;
  fromEmail: string;
  enabled: boolean;
  hasPassword?: boolean;
  updatedAt?: string;
}

export interface SiteSettings {
  ownerId?: string;
  siteName: string;
  siteTagline: string;
  organizationName: string;
  contactEmail: string;
  accentColor: string;
  allowPublicRegistration: boolean;
  enableEmailConfirmations: boolean;
  footerText: string;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  title?: string;
  message: string;
}

export interface KnowledgeBaseFAQ {
  id: string;
  question: string;
  answer: string;
  category?: string;
}

export interface KnowledgeBaseSection {
  id: string;
  title: string;
  content: string;
  order: number;
}

export type ContactChannelType = 'phone' | 'whatsapp' | 'email' | 'social' | 'website' | 'other';

export interface ContactOption {
  id: string;
  type: ContactChannelType;
  label: string;
  value: string;
  link?: string;
}

export interface EventKnowledgeBase {
  eventId: string;
  eventSlug: string;
  eventTitle: string;
  ownerId?: string;
  overview?: string;
  venueDetails?: string;
  scheduleDetails?: string;
  dressCode?: string;
  venueImage?: string;
  galleryImages?: string[];
  contactPhone?: string;
  contactEmail?: string;
  whatsappLink?: string;
  socialLink?: string;
  fallbackMessage?: string;
  fallbackLink?: string;
  sections?: KnowledgeBaseSection[];
  contacts?: ContactOption[];
  faqs: KnowledgeBaseFAQ[];
  updatedAt: string;
}

export interface ChatHistoryItem {
  role: 'user' | 'model';
  parts: Array<{ text: string }>;
}

export type GlobalNotificationType = 'announcement' | 'feature' | 'maintenance' | 'alert';

export interface GlobalNotification {
  id: string;
  title: string;
  message: string;
  type: GlobalNotificationType;
  published: boolean;
  createdAt: string;
  updatedAt?: string;
  createdBy?: string;
}

export interface NotificationReadRecord {
  notificationId: string;
  userId: string;
  readAt: string;
}

// =========================================================================
// INDEPENDENT VOLUNTEER REGISTRATION PRODUCT TYPES
// Strictly separated from Event Forms, Attendees, Tickets, Passes & QR codes.
// No approval workflow or pending/approved/rejected statuses.
// =========================================================================

export type VolunteerFormStatus = 'draft' | 'published' | 'closed';

export interface VolunteerForm {
  id: string;
  slug: string;
  title: string;
  description: string;
  status: VolunteerFormStatus;
  categories: string[];
  whatsappLink: string;
  confirmationEmailSubject?: string;
  confirmationMessage?: string;
  questions: Question[];
  headerImage?: string;
  customQuestionsOnly?: boolean;
  ownerId: string;
  ownerEmail?: string;
  ownerName?: string;
  registrationCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface VolunteerRegistration {
  id: string;
  formId: string;
  formTitle: string;
  formSlug: string;
  ownerId: string;
  ownerEmail?: string;
  ownerName?: string;
  fullName: string;
  email: string;
  phone?: string;
  category: string;
  answers: Record<string, any>;
  whatsappLinkShown?: string;
  confirmationEmailStatus?: 'SENT' | 'FAILED' | 'SKIPPED';
  confirmationEmailError?: string;
  confirmationEmailSentAt?: string;
  createdAt: string;
}

export interface VolunteerProductSettings {
  id: string;
  ownerId: string;
  productEnabled: boolean;
  defaultCategories: string[];
  requireWhatsappLinkOnPublish: boolean;
  allowPlatformEmailFallback: boolean;
  emailFromName: string;
  emailSubjectTemplate: string;
  emailIntroTemplate: string;
  emailFooterText: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface VolunteerEmailLog {
  id: string;
  registrationId: string;
  formId: string;
  formTitle: string;
  ownerId: string;
  recipientEmail: string;
  recipientName: string;
  category: string;
  subject: string;
  whatsappLink: string;
  status: 'SENT' | 'FAILED' | 'SKIPPED';
  provider?: 'owner_smtp' | 'platform_smtp' | 'resend';
  messageId?: string;
  errorMessage?: string;
  timestamp: string;
}

export type ShortLinkCategory =
  | 'event_form'
  | 'child_registration'
  | 'volunteer_form'
  | 'whatsapp'
  | 'helpdesk'
  | 'portal'
  | 'custom';

export interface ShortLink {
  id: string;
  code: string;
  targetUrl: string;
  title: string;
  category: ShortLinkCategory;
  resourceId?: string;
  ownerId: string;
  ownerEmail?: string;
  clicks: number;
  lastClickedAt?: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}


