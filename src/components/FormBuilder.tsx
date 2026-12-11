import React, { useState, useEffect, useRef } from 'react';
import { EventForm, Question, QuestionType, FormStatus } from '../types';
import { dbService, formatShortUrl } from '../services/db';
import {
  Save,
  Eye,
  Plus,
  Trash2,
  MoveUp,
  MoveDown,
  Copy,
  ExternalLink,
  Sparkles,
  Check,
  Image as ImageIcon,
  Calendar,
  MapPin,
  Layers,
  Camera,
  CheckCircle2,
  X,
  AlertCircle,
  RefreshCw,
  FolderOpen,
  Sliders,
  Type,
  AlignLeft,
  Mail,
  Phone,
  Hash,
  List,
  CheckSquare,
  ChevronDown,
  CalendarDays,
  ToggleLeft,
  EyeOff,
  Crop
} from 'lucide-react';
import { PublicForm } from './PublicForm';
import { ImageCropperModal } from './ImageCropperModal';
import { useToast } from '../context/ToastContext';

interface FormBuilderProps {
  initialFormId?: string | null;
  ownerId?: string;
  ownerEmail?: string;
  onFormSaved?: (form: EventForm) => void;
  onOpenPublicLink?: (slug: string) => void;
}

const PRESET_BANNERS = [
  {
    name: 'Main Stage & Gathering',
    url: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?auto=format&fit=crop&w=1600&q=80',
  },
  {
    name: 'Tech Conference',
    url: 'https://images.unsplash.com/photo-1540575467063-178a50c2df87?auto=format&fit=crop&w=1600&q=80',
  },
  {
    name: 'Youth Retreat',
    url: 'https://images.unsplash.com/photo-1517457373958-b7bdd4587205?auto=format&fit=crop&w=1600&q=80',
  },
  {
    name: 'Business Seminar',
    url: 'https://images.unsplash.com/photo-1515187029135-18ee286d815b?auto=format&fit=crop&w=1600&q=80',
  },
  {
    name: 'Music & Concert',
    url: 'https://images.unsplash.com/photo-1465847899084-d164df4dedc6?auto=format&fit=crop&w=1600&q=80',
  },
  {
    name: 'Auditorium Hall',
    url: 'https://images.unsplash.com/photo-1492684223066-81342ee5ff30?auto=format&fit=crop&w=1600&q=80',
  },
];

const QUESTION_TYPE_INFO: Record<
  QuestionType,
  { label: string; icon: React.ComponentType<{ className?: string }>; description: string }
> = {
  short_answer: { label: 'Short Answer', icon: Type, description: 'Single-line text (e.g. name, role)' },
  paragraph: { label: 'Paragraph', icon: AlignLeft, description: 'Longer notes or attendee feedback' },
  email: { label: 'Email', icon: Mail, description: 'Email address with format validation' },
  phone: { label: 'Phone Number', icon: Phone, description: 'Contact / WhatsApp telephone number' },
  number: { label: 'Number', icon: Hash, description: 'Numeric values like age or quantity' },
  multiple_choice: { label: 'Multiple Choice', icon: List, description: 'Single selection from radio pills' },
  checkboxes: { label: 'Checkboxes', icon: CheckSquare, description: 'Multi-select options' },
  dropdown: { label: 'Dropdown', icon: ChevronDown, description: 'Clean selection list' },
  date: { label: 'Date', icon: CalendarDays, description: 'Calendar date picker' },
  yes_no: { label: 'Yes / No', icon: ToggleLeft, description: 'Quick binary decision buttons' },
  image_upload: { label: 'Image Upload', icon: Camera, description: 'Attendee photo, ID, or badge upload' },
  section_header: { label: 'Section Header', icon: Layers, description: 'Visual divider and descriptive header' },
};

export const FormBuilder: React.FC<FormBuilderProps> = ({
  initialFormId,
  ownerId,
  ownerEmail,
  onFormSaved,
  onOpenPublicLink,
}) => {
  const { showToast } = useToast();
  const buildBlankForm = (): EventForm => ({
    id: `form-${Date.now()}`,
    slug: `event-${Date.now().toString().slice(-4)}`,
    title: 'Untitled Event Registration',
    description: 'Provide an overview of your event, programme schedule, and attendance guidelines.',
    status: 'published',
    eventDate: '2027-01-02T10:00',
    eventLocation: 'City Convention Centre, Main Hall',
    coverImage: PRESET_BANNERS[0].url,
    themeColor: '#C0FD02',
    accentColor: '#C0FD02',
    confirmationMessage: 'Thank you for registering! Your delegate pass has been generated.',
    ownerId: ownerId || 'admin-1',
    ownerEmail: ownerEmail || '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    questions: [
      {
        id: `q-${Date.now()}-1`,
        type: 'short_answer',
        title: 'Full Name',
        placeholder: 'e.g. John Doe',
        required: true,
      },
      {
        id: `q-${Date.now()}-2`,
        type: 'email',
        title: 'Email Address',
        placeholder: 'john@example.com',
        required: true,
      },
      {
        id: `q-${Date.now()}-3`,
        type: 'phone',
        title: 'Phone Number',
        placeholder: '+1 (555) 123-4567',
        required: true,
      },
    ],
  });

  const [form, setForm] = useState<EventForm>(() => {
    const targetId =
      initialFormId ||
      (typeof window !== 'undefined' ? sessionStorage.getItem('eventform_editing_form_id') : null) ||
      (typeof window !== 'undefined' && window.location.hash.includes('id=')
        ? window.location.hash.split('id=')[1].split('&')[0]
        : null);

    if (targetId) {
      const existing = dbService.getCachedForm(targetId);
      if (existing && (!ownerId || existing.ownerId === ownerId)) {
        return existing;
      }
    }

    return buildBlankForm();
  });

  const [activeTab, setActiveTab] = useState<'edit' | 'preview' | 'settings'>('edit');
  const [saveStatus, setSaveStatus] = useState<'idle' | 'dirty' | 'saving' | 'saved' | 'error'>('saved');
  const [lastSavedTimestamp, setLastSavedTimestamp] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [shortCode, setShortCode] = useState<string | null>(null);
  const [isLoadingForm, setIsLoadingForm] = useState(false);

  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [cropImageSrc, setCropImageSrc] = useState<string | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isDirty) {
        e.preventDefault();
        e.returnValue = 'You have unsaved changes to this form. Are you sure you want to leave?';
        return e.returnValue;
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  useEffect(() => {
    const formIdToLoad = initialFormId === null ? null : (initialFormId || sessionStorage.getItem('eventform_editing_form_id'));
    if (formIdToLoad) {
      setIsLoadingForm(true);
      dbService.getFormBySlug(formIdToLoad, ownerId).then((found) => {
        if (found && (!ownerId || found.ownerId === ownerId)) {
          setForm(found);
          setSaveStatus('saved');
          setIsDirty(false);
          setLastSavedTimestamp(new Date(found.updatedAt || Date.now()).toLocaleTimeString());
        } else if (ownerId && found && found.ownerId !== ownerId) {
          showToast('You do not have permission to edit another account’s event.', 'error');
          setForm(buildBlankForm());
        }
        setIsLoadingForm(false);
      });
    } else if (initialFormId === null) {
      setForm(buildBlankForm());
      setSaveStatus('dirty');
      setIsDirty(false);
    }
  }, [initialFormId, ownerId]);

  const updateFormState = (updater: (prev: EventForm) => EventForm) => {
    setForm((prev) => {
      const next = updater(prev);
      setIsDirty(true);
      setSaveStatus('dirty');
      return next;
    });
  };

  const processImageFile = (file: File) => {
    const validTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg', 'image/gif'];
    if (!validTypes.includes(file.type.toLowerCase()) && !file.type.startsWith('image/')) {
      showToast('Please select a valid image file (JPG, PNG, WebP)', 'error');
      return;
    }

    if (file.size > 12 * 1024 * 1024) {
      showToast('Image is too large (max 12MB). Please select a smaller photo.', 'error');
      return;
    }

    setUploadingImage(true);
    setUploadProgress(15);

    const reader = new FileReader();

    reader.onprogress = (e) => {
      if (e.lengthComputable) {
        const percent = Math.round((e.loaded / e.total) * 50);
        setUploadProgress(15 + percent);
      }
    };

    reader.onload = (event) => {
      setUploadProgress(70);
      const img = new Image();
      img.onload = () => {
        setUploadProgress(85);
        const canvas = document.createElement('canvas');
        const MAX_WIDTH = 1400;
        const MAX_HEIGHT = 800;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > MAX_WIDTH) {
            height = Math.round((height * MAX_WIDTH) / width);
            width = MAX_WIDTH;
          }
        } else {
          if (height > MAX_HEIGHT) {
            width = Math.round((width * MAX_HEIGHT) / height);
            height = MAX_HEIGHT;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.88);
          setUploadProgress(100);
          setCropImageSrc(compressedDataUrl);
        }
        setTimeout(() => {
          setUploadingImage(false);
          setUploadProgress(0);
        }, 250);
      };

      img.onerror = () => {
        setUploadingImage(false);
        setUploadProgress(0);
        showToast('Unable to process the image file. Please try another image.', 'error');
      };

      img.src = event.target?.result as string;
    };

    reader.onerror = () => {
      setUploadingImage(false);
      setUploadProgress(0);
      showToast('Failed to read image file from device storage.', 'error');
    };

    reader.readAsDataURL(file);
  };

  const handleGalleryFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) processImageFile(file);
    e.target.value = '';
  };

  const handleCameraCapture = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) processImageFile(file);
    e.target.value = '';
  };

  const handleSlugChange = (raw: string) => {
    const slugified = raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    updateFormState((prev) => ({ ...prev, slug: slugified }));
  };

  const handleAddQuestion = (type: QuestionType) => {
    const newQ: Question = {
      id: `q-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      type,
      title: type === 'section_header' ? 'Section Heading' : 'Untitled Question',
      required: type !== 'section_header',
      options: ['multiple_choice', 'checkboxes', 'dropdown'].includes(type)
        ? ['Option 1', 'Option 2', 'Option 3']
        : undefined,
    };

    updateFormState((prev) => ({
      ...prev,
      questions: [...prev.questions, newQ],
    }));
    showToast(`Added ${QUESTION_TYPE_INFO[type]?.label || type} question`, 'info');
  };

  const handleUpdateQuestion = (qId: string, updates: Partial<Question>) => {
    updateFormState((prev) => ({
      ...prev,
      questions: prev.questions.map((q) => (q.id === qId ? { ...q, ...updates } : q)),
    }));
  };

  const handleDeleteQuestion = (qId: string) => {
    updateFormState((prev) => ({
      ...prev,
      questions: prev.questions.filter((q) => q.id !== qId),
    }));
    showToast('Question removed from form', 'info');
  };

  const handleDuplicateQuestion = (qId: string) => {
    const qIndex = form.questions.findIndex((q) => q.id === qId);
    if (qIndex < 0) return;
    const targetQ = form.questions[qIndex];
    const duplicatedQ: Question = {
      ...targetQ,
      id: `q-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      title: `${targetQ.title} (Copy)`,
      options: targetQ.options ? [...targetQ.options] : undefined,
    };
    const nextQuestions = [...form.questions];
    nextQuestions.splice(qIndex + 1, 0, duplicatedQ);
    updateFormState((prev) => ({ ...prev, questions: nextQuestions }));
    showToast('Question duplicated', 'info');
  };

  const handleMoveQuestion = (index: number, direction: 'up' | 'down') => {
    const newQuestions = [...form.questions];
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= newQuestions.length) return;

    const temp = newQuestions[index];
    newQuestions[index] = newQuestions[targetIdx];
    newQuestions[targetIdx] = temp;

    updateFormState((prev) => ({ ...prev, questions: newQuestions }));
  };

  const handleAddOption = (qId: string) => {
    updateFormState((prev) => ({
      ...prev,
      questions: prev.questions.map((q) => {
        if (q.id === qId) {
          const currentOpts = q.options || [];
          return {
            ...q,
            options: [...currentOpts, `Option ${currentOpts.length + 1}`],
          };
        }
        return q;
      }),
    }));
  };

  const handleUpdateOption = (qId: string, optIndex: number, value: string) => {
    updateFormState((prev) => ({
      ...prev,
      questions: prev.questions.map((q) => {
        if (q.id === qId && q.options) {
          const next = [...q.options];
          next[optIndex] = value;
          return { ...q, options: next };
        }
        return q;
      }),
    }));
  };

  const handleDeleteOption = (qId: string, optIndex: number) => {
    updateFormState((prev) => ({
      ...prev,
      questions: prev.questions.map((q) => {
        if (q.id === qId && q.options) {
          return {
            ...q,
            options: q.options.filter((_, idx) => idx !== optIndex),
          };
        }
        return q;
      }),
    }));
  };

  const handleSave = async (statusOverride?: FormStatus) => {
    setSaveStatus('saving');
    const resolvedOwnerId = ownerId || form.ownerId || 'admin-1';
    const resolvedOwnerEmail =
      (ownerId ? ownerEmail : form.ownerEmail || ownerEmail) || '';
    const toSave: EventForm = {
      ...form,
      ownerId: resolvedOwnerId,
      ownerEmail: resolvedOwnerEmail,
      status: statusOverride || form.status,
      updatedAt: new Date().toISOString(),
    };

    try {
      const saved = await dbService.saveForm(toSave);
      setForm(saved);
      setIsDirty(false);
      setSaveStatus('saved');
      const timeStr = new Date().toLocaleTimeString();
      setLastSavedTimestamp(timeStr);
      sessionStorage.setItem('eventform_editing_form_id', saved.id);

      const isPub = (statusOverride || form.status) === 'published';
      showToast(
        isPub ? 'Event form published successfully!' : 'Changes saved successfully!',
        'success'
      );

      if (onFormSaved) {
        onFormSaved(saved);
      }

      if (saved.slug) {
        dbService
          .getOrCreateShortLink(
            {
              targetUrl: `/#f=${saved.slug}`,
              title: `Event Form: ${saved.title || saved.slug}`,
              category: 'event_form',
              resourceId: saved.id,
              ownerId: saved.ownerId || ownerId,
            },
            !ownerId
          )
          .then((sl) => setShortCode(sl.code))
          .catch(() => {});
      }
    } catch (err) {
      console.error('Failed to save form:', err);
      setSaveStatus('error');
      showToast('Could not save form. Please check your connection and retry.', 'error');
    }
  };

  useEffect(() => {
    if (!form.slug) {
      setShortCode(null);
      return;
    }
    let cancelled = false;
    const isAdminScope = !ownerId;
    const target = `/#f=${form.slug}`;
    const timer = setTimeout(() => {
      dbService
        .getOrCreateShortLink(
          {
            targetUrl: target,
            title: `Event Form: ${form.title || form.slug}`,
            category: 'event_form',
            resourceId: form.id,
            ownerId: form.ownerId || ownerId,
          },
          isAdminScope
        )
        .then((sl) => {
          if (!cancelled && sl?.code) {
            setShortCode(sl.code);
          }
        })
        .catch(() => {
          dbService
            .getShortLinks(ownerId, isAdminScope)
            .then((list) => {
              if (cancelled) return;
              const match = list.find((item) => item.active !== false && item.targetUrl === target);
              setShortCode(match?.code || null);
            })
            .catch(() => {});
        });
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [form.slug, form.id, ownerId]);

  const publicUrl = shortCode ? formatShortUrl(shortCode) : `${window.location.origin}/#f=${form.slug}`;

  const copyPublicLink = async () => {
    try {
      let urlToCopy = publicUrl;
      if (!shortCode && form.slug) {
        try {
          const sl = await dbService.getOrCreateShortLink(
            {
              targetUrl: `/#f=${form.slug}`,
              title: `Event Form: ${form.title || form.slug}`,
              category: 'event_form',
              resourceId: form.id,
              ownerId: form.ownerId || ownerId,
            },
            !ownerId
          );
          setShortCode(sl.code);
          urlToCopy = formatShortUrl(sl.code);
        } catch {
          // fallback to standard URL
        }
      }
      await navigator.clipboard.writeText(urlToCopy);
      setCopiedLink(true);
      showToast(
        urlToCopy.includes('/s/')
          ? `Short link copied: ${urlToCopy}`
          : 'Public registration link copied to clipboard!',
        'success'
      );
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      showToast('Could not copy link automatically.', 'error');
    }
  };

  if (isLoadingForm) {
    return (
      <div className="max-w-4xl mx-auto py-16 text-center font-sans">
        <div className="w-10 h-10 border-4 border-[#C0FD02] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
        <p className="text-sm font-semibold text-[#E8E8E8]/80">Loading form details...</p>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-20 text-gray-900 font-sans">
      <input
        type="file"
        ref={galleryInputRef}
        accept="image/jpeg,image/png,image/webp,image/jpg,image/gif"
        onChange={handleGalleryFileSelect}
        className="hidden"
      />
      <input
        type="file"
        ref={cameraInputRef}
        accept="image/*"
        capture="environment"
        onChange={handleCameraCapture}
        className="hidden"
      />

      {/* Top Builder Control Header */}
      <div className="bg-white rounded-3xl p-4 sm:p-5 border border-gray-200 shadow-xl flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-3.5 h-3.5 rounded-full bg-[#A3E635] shrink-0" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-base sm:text-lg font-black text-gray-900 leading-tight truncate max-w-xs sm:max-w-md">
                {form.title || 'Untitled Form'}
              </h2>
              <span
                className={`text-[10px] uppercase tracking-wider font-extrabold px-2.5 py-0.5 rounded-full shrink-0 border ${
                  form.status === 'published'
                    ? 'bg-[#A3E635] text-black border-lime-400'
                    : form.status === 'draft'
                    ? 'bg-amber-300 text-black border-amber-400'
                    : form.status === 'closed'
                    ? 'bg-rose-300 text-black border-rose-400'
                    : 'bg-zinc-200 text-black border-zinc-300'
                }`}
              >
                {form.status === 'draft' ? 'Unpublished' : form.status}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 mt-0.5">
              <span className="font-mono text-lime-700 font-semibold">
                {shortCode ? `/s/${shortCode}` : `/f/${form.slug}`}
              </span>
              <span>•</span>
              {saveStatus === 'saving' && (
                <span className="inline-flex items-center gap-1 text-lime-700 font-bold">
                  <RefreshCw className="w-3 h-3 animate-spin" /> Saving changes...
                </span>
              )}
              {saveStatus === 'saved' && (
                <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Saved {lastSavedTimestamp ? `at ${lastSavedTimestamp}` : 'successfully'}
                </span>
              )}
              {saveStatus === 'dirty' && (
                <span className="inline-flex items-center gap-1.5 text-amber-700 font-bold">
                  <span className="w-2 h-2 rounded-full bg-amber-500" /> Unsaved changes
                </span>
              )}
              {saveStatus === 'error' && (
                <span className="inline-flex items-center gap-1 text-red-600 font-bold">
                  <AlertCircle className="w-3.5 h-3.5" /> Save failed (Retry)
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Action Tabs */}
        <div className="flex items-center gap-1 bg-[#16231C] p-1.5 rounded-2xl border border-white/10">
          <button
            onClick={() => setActiveTab('edit')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
              activeTab === 'edit'
                ? 'bg-[#C0FD02] text-[#0A140F]'
                : 'text-[#E8E8E8]/70 hover:text-[#E8E8E8]'
            }`}
          >
            Questions ({form.questions.length})
          </button>
          <button
            onClick={() => setActiveTab('preview')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
              activeTab === 'preview'
                ? 'bg-[#C0FD02] text-[#0A140F]'
                : 'text-[#E8E8E8]/70 hover:text-[#E8E8E8]'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            Live Preview
          </button>
          <button
            onClick={() => setActiveTab('settings')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
              activeTab === 'settings'
                ? 'bg-[#C0FD02] text-[#0A140F]'
                : 'text-[#E8E8E8]/70 hover:text-[#E8E8E8]'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            Banner & Details
          </button>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => void copyPublicLink()}
            title={shortCode ? `Copy Short Link (/s/${shortCode})` : 'Generate & Copy Short Link'}
            className="inline-flex items-center gap-1 px-3 py-2 bg-[#16231C] hover:bg-white/10 text-[#E8E8E8] border border-white/15 text-xs font-bold rounded-xl transition cursor-pointer"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5 text-[#C0FD02]" /> : <Copy className="w-3.5 h-3.5 text-[#C0FD02]" />}
            <span className="hidden sm:inline">{copiedLink ? 'Copied Short Link' : 'Short Link'}</span>
          </button>

          {onOpenPublicLink && (
            <button
              onClick={() => onOpenPublicLink(form.slug)}
              title="Open Public Form in standalone view"
              className="inline-flex items-center gap-1 px-3 py-2 bg-[#16231C] hover:bg-white/10 text-[#C0FD02] border border-[#C0FD02]/35 text-xs font-bold rounded-xl transition cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Open Form</span>
            </button>
          )}

          {form.status === 'published' ? (
            <button
              onClick={() => handleSave('draft')}
              disabled={saveStatus === 'saving'}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#16231C] hover:bg-white/10 text-[#E8E8E8] border border-white/15 text-xs font-bold rounded-xl transition cursor-pointer disabled:opacity-50"
              title="Unpublish this form to stop accepting public submissions"
            >
              <EyeOff className="w-3.5 h-3.5 text-[#C0FD02]" />
              Unpublish Form
            </button>
          ) : (
            <button
              onClick={() => handleSave('draft')}
              disabled={saveStatus === 'saving'}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#16231C] hover:bg-white/10 text-[#E8E8E8] border border-white/15 text-xs font-bold rounded-xl transition cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5 text-[#C0FD02]" />
              Save Draft
            </button>
          )}

          <button
            onClick={() => handleSave('published')}
            disabled={saveStatus === 'saving'}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#C0FD02] hover:brightness-95 text-[#0A140F] text-xs font-extrabold rounded-xl transition cursor-pointer disabled:opacity-50 active:scale-95"
          >
            {saveStatus === 'saving' ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                Saving...
              </>
            ) : saveStatus === 'saved' && !isDirty ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-[#0A140F]" />
                {form.status === 'published' ? 'Published' : 'Saved'}
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                {form.status === 'published' ? 'Save & Update' : 'Publish Form'}
              </>
            )}
          </button>
        </div>
      </div>

      {/* VIEW: QUESTION EDITOR */}
      {activeTab === 'edit' && (
        <div className="space-y-6">
          {/* Form Header Card */}
          <div className="bg-[#0F1B15] rounded-3xl border border-white/10 shadow-xl overflow-hidden">
            <div className="h-1.5 w-full bg-[#C0FD02]" />

            {/* Event Cover Image Area */}
            <div className="relative">
              {form.coverImage ? (
                <div className="aspect-[16/9] sm:aspect-[21/9] max-h-64 w-full overflow-hidden relative group bg-[#0A140F]">
                  <img
                    src={form.coverImage}
                    alt={form.title}
                    className="w-full h-full object-cover object-center"
                  />
                  <div className="absolute inset-0 bg-[#0A140F]/55 opacity-0 group-hover:opacity-100 transition-opacity flex flex-wrap items-center justify-center gap-3 p-4">
                    <button
                      type="button"
                      onClick={() => form.coverImage && setCropImageSrc(form.coverImage)}
                      className="px-3.5 py-2 bg-[#C0FD02] hover:brightness-95 text-[#0A140F] rounded-xl text-xs font-extrabold shadow-md transition flex items-center gap-1.5 cursor-pointer"
                    >
                      <Crop className="w-3.5 h-3.5" />
                      Crop Image
                    </button>
                    <button
                      type="button"
                      onClick={() => galleryInputRef.current?.click()}
                      className="px-3.5 py-2 bg-[#0F1B15] hover:bg-[#16231C] text-[#E8E8E8] border border-white/20 rounded-xl text-xs font-bold shadow-md transition flex items-center gap-1.5 cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-[#C0FD02]" />
                      Browse Gallery
                    </button>
                    <button
                      type="button"
                      onClick={() => cameraInputRef.current?.click()}
                      className="px-3.5 py-2 bg-[#0F1B15] hover:bg-[#16231C] text-[#E8E8E8] border border-white/20 rounded-xl text-xs font-bold shadow-md transition flex items-center gap-1.5 cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5 text-[#C0FD02]" />
                      Take Photo
                    </button>
                    <button
                      type="button"
                      onClick={() => updateFormState((prev) => ({ ...prev, coverImage: undefined }))}
                      className="px-3.5 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold shadow-md transition flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-6 bg-[#16231C] border-b border-white/10 flex flex-col items-center justify-center text-center">
                  <div className="w-12 h-12 rounded-2xl bg-[#C0FD02]/15 text-[#C0FD02] border border-[#C0FD02]/35 flex items-center justify-center mb-2">
                    <ImageIcon className="w-6 h-6" />
                  </div>
                  <h4 className="text-sm font-bold text-[#E8E8E8]">Add an Event Cover Banner</h4>
                  <p className="text-xs text-[#E8E8E8]/65 max-w-sm mt-0.5 mb-3">
                    Upload an image from your device gallery, snap with your camera, or choose a preset. Images display in their original colors.
                  </p>
                  <div className="flex flex-wrap gap-2 justify-center">
                    <button
                      type="button"
                      onClick={() => galleryInputRef.current?.click()}
                      className="px-4 py-2 bg-[#C0FD02] hover:brightness-95 text-[#0A140F] rounded-xl text-xs font-extrabold transition flex items-center gap-1.5 cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      Browse Gallery / Files
                    </button>
                    <button
                      type="button"
                      onClick={() => cameraInputRef.current?.click()}
                      className="px-4 py-2 bg-[#0F1B15] hover:bg-white/10 text-[#E8E8E8] border border-white/15 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5 text-[#C0FD02]" />
                      Take Photo (Camera)
                    </button>
                  </div>
                </div>
              )}

              {uploadingImage && (
                <div className="absolute inset-0 bg-[#0A140F]/90 backdrop-blur-xs flex flex-col items-center justify-center p-6 z-10">
                  <div className="w-full max-w-xs space-y-2 text-center">
                    <div className="flex justify-between text-xs font-bold text-[#E8E8E8]">
                      <span>Optimizing &amp; storing image...</span>
                      <span className="text-[#C0FD02]">{uploadProgress}%</span>
                    </div>
                    <div className="w-full bg-[#16231C] h-2.5 rounded-full overflow-hidden border border-white/10">
                      <div
                        className="bg-[#C0FD02] h-full transition-all duration-300 rounded-full"
                        style={{ width: `${uploadProgress}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-[#E8E8E8]/65">Preparing high-resolution cloud persistent image...</p>
                  </div>
                </div>
              )}
            </div>

            {/* Title and Description Inputs */}
            <div className="p-6 sm:p-8 space-y-4">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#E8E8E8]/55 mb-1">
                  Event Form Title
                </label>
                <input
                  type="text"
                  value={form.title}
                  onChange={(e) => updateFormState((prev) => ({ ...prev, title: e.target.value }))}
                  placeholder="e.g. Annual Innovation Summit 2026"
                  className="w-full text-2xl sm:text-3xl font-black text-[#E8E8E8] bg-transparent border-0 border-b-2 border-white/10 focus:border-[#C0FD02] focus:ring-0 px-0 pb-2 transition placeholder:text-[#E8E8E8]/25 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#E8E8E8]/55 mb-1">
                  Event Description &amp; Guidelines
                </label>
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(e) => updateFormState((prev) => ({ ...prev, description: e.target.value }))}
                  placeholder="Provide an overview of your event, programme schedule, and attendance instructions..."
                  className="w-full text-sm text-[#E8E8E8] bg-[#16231C] border border-white/10 rounded-2xl p-4 focus:outline-none focus:border-[#C0FD02] focus:ring-2 focus:ring-[#C0FD02]/20 transition leading-relaxed placeholder:text-[#E8E8E8]/35"
                />
              </div>

              {/* Event Metadata Mini Strip */}
              <div className="pt-2 flex flex-wrap gap-3 text-xs text-[#E8E8E8]/80">
                <div className="flex items-center gap-1.5 bg-[#16231C] px-3 py-1.5 rounded-xl border border-white/10">
                  <Calendar className="w-3.5 h-3.5 text-[#C0FD02]" />
                  <span>{form.eventDate ? new Date(form.eventDate).toLocaleDateString() : 'No date set'}</span>
                </div>
                <div className="flex items-center gap-1.5 bg-[#16231C] px-3 py-1.5 rounded-xl border border-white/10">
                  <MapPin className="w-3.5 h-3.5 text-[#C0FD02]" />
                  <span className="truncate max-w-[200px]">{form.eventLocation || 'No venue specified'}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('settings')}
                  className="text-xs text-[#C0FD02] hover:underline font-bold flex items-center gap-1 ml-auto cursor-pointer"
                >
                  <Sliders className="w-3.5 h-3.5" />
                  Edit Schedule &amp; Banner
                </button>
              </div>
            </div>
          </div>

          {/* Questions Container */}
          <div className="space-y-4">
            <div className="flex items-center justify-between px-2">
              <h3 className="text-sm font-extrabold text-[#E8E8E8] uppercase tracking-wider">
                Registration Questions ({form.questions.length})
              </h3>
              <span className="text-xs text-[#E8E8E8]/60">
                Use Move Up / Down to reorder questions
              </span>
            </div>

            {form.questions.map((q, index) => {
              const TypeIcon = QUESTION_TYPE_INFO[q.type]?.icon || Type;

              return (
                <div
                  key={q.id}
                  className="bg-[#0F1B15] rounded-3xl p-5 sm:p-6 border border-white/10 hover:border-[#C0FD02]/35 transition-all space-y-4 relative group shadow-lg"
                >
                  <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
                    <div className="flex items-center gap-2.5 flex-1">
                      <span className="w-7 h-7 rounded-xl bg-[#C0FD02] text-[#0A140F] text-xs font-black flex items-center justify-center shrink-0">
                        {index + 1}
                      </span>
                      <input
                        type="text"
                        value={q.title}
                        onChange={(e) => handleUpdateQuestion(q.id, { title: e.target.value })}
                        placeholder="Question title"
                        className="text-base font-bold text-[#E8E8E8] bg-transparent flex-1 border-0 border-b border-white/10 focus:border-[#C0FD02] focus:outline-none px-1 py-1 transition"
                      />
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="relative">
                        <select
                          value={q.type}
                          onChange={(e) => handleUpdateQuestion(q.id, { type: e.target.value as QuestionType })}
                          className="pl-8 pr-8 py-2 bg-[#16231C] border border-white/15 rounded-xl text-xs font-bold text-[#E8E8E8] focus:border-[#C0FD02] focus:outline-none cursor-pointer appearance-none"
                        >
                          {Object.entries(QUESTION_TYPE_INFO).map(([key, info]) => (
                            <option key={key} value={key}>
                              {info.label}
                            </option>
                          ))}
                        </select>
                        <TypeIcon className="w-3.5 h-3.5 text-[#C0FD02] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <ChevronDown className="w-3.5 h-3.5 text-[#E8E8E8]/55 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                    </div>
                  </div>

                  <div>
                    <input
                      type="text"
                      value={q.description || ''}
                      onChange={(e) => handleUpdateQuestion(q.id, { description: e.target.value })}
                      placeholder="Optional description or placeholder helper text..."
                      className="w-full text-xs text-[#E8E8E8]/85 border border-white/10 bg-[#16231C] rounded-xl px-3 py-2 focus:border-[#C0FD02] focus:outline-none placeholder-[#E8E8E8]/35 transition"
                    />
                  </div>

                  {['multiple_choice', 'checkboxes', 'dropdown'].includes(q.type) && (
                    <div className="pl-4 border-l-2 border-[#C0FD02]/50 space-y-2 py-1">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-[#E8E8E8]/55">
                        Options List:
                      </div>
                      {(q.options || []).map((opt, optIdx) => (
                        <div key={optIdx} className="flex items-center gap-2">
                          <span className="w-2 h-2 rounded-full bg-[#C0FD02] shrink-0" />
                          <input
                            type="text"
                            value={opt}
                            onChange={(e) => handleUpdateOption(q.id, optIdx, e.target.value)}
                            className="flex-1 text-xs bg-[#16231C] text-[#E8E8E8] border border-white/10 rounded-xl px-3 py-1.5 focus:border-[#C0FD02] focus:outline-none"
                          />
                          {(q.options?.length || 0) > 1 && (
                            <button
                              type="button"
                              onClick={() => handleDeleteOption(q.id, optIdx)}
                              className="text-[#E8E8E8]/50 hover:text-red-400 p-1 rounded-lg transition cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() => handleAddOption(q.id)}
                        className="text-xs text-[#C0FD02] hover:underline font-bold flex items-center gap-1 pt-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add Option
                      </button>
                    </div>
                  )}

                  {q.type === 'yes_no' && (
                    <div className="flex gap-2 text-xs">
                      <span className="px-3 py-1.5 bg-[#16231C] border border-white/10 text-[#E8E8E8]/80 rounded-xl font-semibold">Yes</span>
                      <span className="px-3 py-1.5 bg-[#16231C] border border-white/10 text-[#E8E8E8]/80 rounded-xl font-semibold">No</span>
                    </div>
                  )}

                  {q.type === 'image_upload' && (
                    <div className="p-3 bg-[#16231C] border border-[#C0FD02]/30 rounded-2xl flex items-center gap-3 text-xs text-[#E8E8E8]/85 font-medium">
                      <Camera className="w-5 h-5 text-[#C0FD02] shrink-0" />
                      <span>Registrants can upload a headshot photo or ID badge directly from phone camera or gallery.</span>
                    </div>
                  )}

                  <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs">
                    {q.type !== 'section_header' ? (
                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={q.required}
                          onChange={(e) => handleUpdateQuestion(q.id, { required: e.target.checked })}
                          className="w-4 h-4 accent-[#C0FD02] rounded"
                        />
                        <span className={`font-bold ${q.required ? 'text-[#C0FD02]' : 'text-[#E8E8E8]/60'}`}>
                          {q.required ? 'Required *' : 'Optional'}
                        </span>
                      </label>
                    ) : (
                      <span className="text-[11px] text-[#E8E8E8]/55 font-semibold">Section Divider</span>
                    )}

                    <div className="flex items-center gap-1 ml-auto">
                      <button
                        type="button"
                        onClick={() => handleMoveQuestion(index, 'up')}
                        disabled={index === 0}
                        title="Move question up"
                        className="p-1.5 text-[#E8E8E8]/60 hover:text-[#C0FD02] hover:bg-white/10 rounded-lg transition disabled:opacity-30 cursor-pointer"
                      >
                        <MoveUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveQuestion(index, 'down')}
                        disabled={index === form.questions.length - 1}
                        title="Move question down"
                        className="p-1.5 text-[#E8E8E8]/60 hover:text-[#C0FD02] hover:bg-white/10 rounded-lg transition disabled:opacity-30 cursor-pointer"
                      >
                        <MoveDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDuplicateQuestion(q.id)}
                        title="Duplicate question"
                        className="p-1.5 text-[#E8E8E8]/60 hover:text-[#C0FD02] hover:bg-white/10 rounded-lg transition cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteQuestion(q.id)}
                        title="Delete question"
                        className="p-1.5 text-[#E8E8E8]/60 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Quick Add Question Panel */}
          <div className="bg-[#0F1B15] rounded-3xl p-6 border border-white/10 shadow-xl space-y-3">
            <h4 className="text-xs font-black uppercase tracking-wider text-[#E8E8E8]/70 flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#C0FD02]" />
              Add Question to Form
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2">
              {Object.entries(QUESTION_TYPE_INFO).map(([key, info]) => {
                const Icon = info.icon;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handleAddQuestion(key as QuestionType)}
                    className="p-3 bg-[#16231C] hover:border-[#C0FD02]/60 border border-white/10 rounded-2xl text-left transition group cursor-pointer"
                  >
                    <Icon className="w-4 h-4 text-[#C0FD02] mb-1.5 transition" />
                    <div className="text-xs font-bold text-[#E8E8E8] group-hover:text-[#C0FD02]">
                      {info.label}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* VIEW: LIVE PREVIEW */}
      {activeTab === 'preview' && (
        <div className="space-y-4">
          <div className="bg-[#0F1B15] border border-[#C0FD02]/35 rounded-2xl p-4 text-xs text-[#E8E8E8] flex items-center justify-between">
            <div className="flex items-center gap-2 font-medium">
              <Eye className="w-4 h-4 text-[#C0FD02] shrink-0" />
              <span>
                <strong>Live Preview Mode:</strong> This is how attendees experience your registration form on mobile &amp; desktop.
              </span>
            </div>
            <button
              onClick={() => setActiveTab('edit')}
              className="font-bold underline cursor-pointer text-[#C0FD02] shrink-0 ml-2"
            >
              Return to Editor
            </button>
          </div>
          <PublicForm slugOrId={form.slug} initialForm={form} isPreview={true} />
        </div>
      )}

      {/* VIEW: BANNER & DETAILS */}
      {activeTab === 'settings' && (
        <div className="space-y-6">
          <div className="bg-[#0F1B15] rounded-3xl p-6 sm:p-8 border border-white/10 shadow-xl space-y-4">
            <h3 className="text-base font-bold text-[#E8E8E8] flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#C0FD02]" />
              Event Schedule &amp; Location Details
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-[#E8E8E8]/80 mb-1">
                  Public URL Slug
                </label>
                <div className="flex rounded-xl overflow-hidden border border-white/10">
                  <span className="inline-flex items-center px-3 bg-[#0A140F] text-[#E8E8E8]/55 text-xs font-mono border-r border-white/10">
                    /f/
                  </span>
                  <input
                    type="text"
                    value={form.slug}
                    onChange={(e) => handleSlugChange(e.target.value)}
                    className="flex-1 min-w-0 block w-full px-3 py-2 text-xs bg-[#16231C] text-[#E8E8E8] focus:outline-none focus:ring-1 focus:ring-[#C0FD02] font-mono"
                  />
                </div>
                {shortCode && (
                  <div className="mt-1.5 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#C0FD02]/10 border border-[#C0FD02]/30 text-[11px]">
                    <span className="font-mono font-bold text-[#C0FD02] truncate">
                      Short Link: {formatShortUrl(shortCode)}
                    </span>
                    <button
                      type="button"
                      onClick={copyPublicLink}
                      className="text-[10px] font-black uppercase tracking-wider text-[#0A140F] bg-[#C0FD02] px-2 py-0.5 rounded cursor-pointer shrink-0"
                    >
                      {copiedLink ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-[#E8E8E8]/80 mb-1">
                  Form Status
                </label>
                <select
                  value={form.status}
                  onChange={(e) => updateFormState((prev) => ({ ...prev, status: e.target.value as FormStatus }))}
                  style={{ color: '#000000', WebkitTextFillColor: '#000000' }}
                  className="w-full px-3 py-2 text-xs font-bold border border-lime-400/50 rounded-xl focus:border-[#C0FD02] focus:outline-none bg-white text-black"
                >
                  <option value="draft" className="text-black bg-white font-semibold">Draft (Private)</option>
                  <option value="published" className="text-black bg-white font-semibold">Published (Open for Registration)</option>
                  <option value="closed" className="text-black bg-white font-semibold">Closed (Submissions Disabled)</option>
                  <option value="archived" className="text-black bg-white font-semibold">Archived</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#E8E8E8]/80 mb-1">
                  Event Date &amp; Time
                </label>
                <input
                  type="datetime-local"
                  value={form.eventDate || ''}
                  onChange={(e) => updateFormState((prev) => ({ ...prev, eventDate: e.target.value }))}
                  className="w-full px-3 py-2 text-xs bg-[#16231C] text-[#E8E8E8] border border-white/10 rounded-xl focus:border-[#C0FD02] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#E8E8E8]/80 mb-1">
                  Event Venue / Location
                </label>
                <input
                  type="text"
                  placeholder="Auditorium, Address, or Online Webinar URL"
                  value={form.eventLocation || ''}
                  onChange={(e) => updateFormState((prev) => ({ ...prev, eventLocation: e.target.value }))}
                  className="w-full px-3 py-2 text-xs bg-[#16231C] text-[#E8E8E8] border border-white/10 rounded-xl focus:border-[#C0FD02] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#E8E8E8]/80 mb-1">
                Custom Post-Registration Confirmation Message
              </label>
              <textarea
                rows={2}
                value={form.confirmationMessage || ''}
                onChange={(e) => updateFormState((prev) => ({ ...prev, confirmationMessage: e.target.value }))}
                className="w-full px-3 py-2 text-xs bg-[#16231C] text-[#E8E8E8] border border-white/10 rounded-xl focus:border-[#C0FD02] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#E8E8E8]/80 mb-1">
                WhatsApp Group / Community Link (Shown after successful registration)
              </label>
              <input
                type="url"
                placeholder="https://chat.whatsapp.com/..."
                value={form.whatsappLink || ''}
                onChange={(e) => updateFormState((prev) => ({ ...prev, whatsappLink: e.target.value }))}
                className="w-full px-3 py-2 text-xs bg-[#16231C] text-[#E8E8E8] border border-white/10 rounded-xl focus:border-[#C0FD02] focus:outline-none font-mono"
              />
            </div>
          </div>

          {/* Form Theme & Accent Color Customizer */}
          <div className="bg-[#0F1B15] rounded-3xl p-6 sm:p-8 border border-white/10 shadow-xl space-y-4">
            <h3 className="text-base font-bold text-[#E8E8E8] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#C0FD02]" />
              Form Theme &amp; Accent Color
            </h3>
            <p className="text-xs text-[#E8E8E8]/70 leading-relaxed">
              Choose a custom accent color for buttons, badges, highlights, and borders on your registration form and ticket pass.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { name: 'Electric Lime', value: '#C0FD02' },
                { name: 'Emerald Green', value: '#10B981' },
                { name: 'Vibrant Blue', value: '#3B82F6' },
                { name: 'Neon Amber', value: '#F59E0B' },
                { name: 'Electric Violet', value: '#8B5CF6' },
                { name: 'Hot Rose', value: '#F43F5E' },
                { name: 'Cyan Aqua', value: '#06B6D4' },
                { name: 'Pure White', value: '#FFFFFF' },
              ].map((color) => {
                const isSelected = (form.themeColor || '#C0FD02') === color.value;
                return (
                  <button
                    key={color.value}
                    type="button"
                    onClick={() => updateFormState((prev) => ({ ...prev, themeColor: color.value, accentColor: color.value }))}
                    className={`p-3 rounded-2xl border transition flex items-center gap-3 cursor-pointer ${
                      isSelected ? 'bg-white/10 border-white text-[#E8E8E8]' : 'bg-[#16231C] border-white/10 text-[#E8E8E8]/75 hover:border-white/30'
                    }`}
                  >
                    <span className="w-5 h-5 rounded-full shrink-0 border border-white/20" style={{ backgroundColor: color.value }} />
                    <span className="text-xs font-bold truncate">{color.name}</span>
                  </button>
                );
              })}
            </div>
            <div className="pt-2 flex items-center gap-3">
              <label className="text-xs font-semibold text-[#E8E8E8]/70">Custom Hex:</label>
              <input
                type="color"
                value={form.themeColor || '#C0FD02'}
                onChange={(e) => updateFormState((prev) => ({ ...prev, themeColor: e.target.value, accentColor: e.target.value }))}
                className="w-10 h-8 rounded bg-[#16231C] border border-white/20 cursor-pointer"
              />
              <input
                type="text"
                value={form.themeColor || '#C0FD02'}
                onChange={(e) => updateFormState((prev) => ({ ...prev, themeColor: e.target.value, accentColor: e.target.value }))}
                className="w-28 px-3 py-1.5 text-xs bg-[#16231C] border border-white/10 rounded-xl font-mono text-[#E8E8E8]"
              />
            </div>
          </div>

          {/* Event Cover Banner Settings */}
          <div className="bg-[#0F1B15] rounded-3xl p-6 sm:p-8 border border-white/10 shadow-xl space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-base font-bold text-[#E8E8E8] flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-[#C0FD02]" />
                Event Cover Banner
              </h3>

              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#16231C] border border-[#C0FD02]/35 text-[11px] font-bold text-[#E8E8E8]">
                <span className="w-3 h-3 rounded-full bg-[#C0FD02]" />
                <span>Unified Theme: Jet Black · Electric Lime · Off White</span>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="block text-xs font-bold text-[#E8E8E8]/80">
                  Upload or Choose Cover Banner (Displays in original colors)
                </label>
                {form.coverImage && (
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => form.coverImage && setCropImageSrc(form.coverImage)}
                      className="inline-flex items-center gap-1 text-[11px] text-[#C0FD02] hover:underline font-bold cursor-pointer"
                    >
                      <Crop className="w-3 h-3" />
                      Crop Current Image
                    </button>
                    <button
                      type="button"
                      onClick={() => updateFormState((prev) => ({ ...prev, coverImage: undefined }))}
                      className="inline-flex items-center gap-1 text-[11px] text-red-400 hover:text-red-300 font-semibold cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                      Remove Picture
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2 mb-4">
                <button
                  type="button"
                  onClick={() => galleryInputRef.current?.click()}
                  className="px-4 py-2.5 bg-[#C0FD02] hover:brightness-95 text-[#0A140F] rounded-xl text-xs font-extrabold transition flex items-center gap-2 cursor-pointer"
                >
                  <FolderOpen className="w-4 h-4" />
                  Select from Gallery / Device Files
                </button>
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="px-4 py-2.5 bg-[#16231C] hover:bg-white/10 text-[#E8E8E8] border border-white/15 rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer"
                >
                  <Camera className="w-4 h-4 text-[#C0FD02]" />
                  Take Picture (Camera)
                </button>
                {form.coverImage && (
                  <button
                    type="button"
                    onClick={() => form.coverImage && setCropImageSrc(form.coverImage)}
                    className="px-4 py-2.5 bg-[#16231C] hover:bg-white/10 text-[#C0FD02] border border-[#C0FD02]/35 rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer"
                  >
                    <Crop className="w-4 h-4" />
                    Crop Cover Image
                  </button>
                )}
              </div>

              <div className="text-[11px] font-bold text-[#E8E8E8]/55 uppercase tracking-wider mb-2">
                Or Select from Curated Gallery:
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-3">
                {PRESET_BANNERS.map((banner, bIdx) => (
                  <div
                    key={bIdx}
                    onClick={() => updateFormState((prev) => ({ ...prev, coverImage: banner.url }))}
                    className={`h-20 rounded-2xl overflow-hidden relative cursor-pointer border-2 transition ${
                      form.coverImage === banner.url ? 'border-[#C0FD02] ring-2 ring-[#C0FD02]/40' : 'border-white/15 opacity-85 hover:opacity-100'
                    }`}
                  >
                    <img src={banner.url} alt={banner.name} className="w-full h-full object-cover" />
                    <div className="absolute inset-x-0 bottom-0 bg-[#0A140F]/75 px-2 py-1">
                      <span className="text-[10px] font-bold text-[#E8E8E8] truncate block">{banner.name}</span>
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#E8E8E8]/55 uppercase tracking-wider mb-1">
                  Or Paste Custom Image URL:
                </label>
                <input
                  type="text"
                  inputMode="url"
                  placeholder="https://images.unsplash.com/photo-... or /api/media/..."
                  value={form.coverImage || ''}
                  onChange={(e) => updateFormState((prev) => ({ ...prev, coverImage: e.target.value }))}
                  className="w-full px-3 py-2 text-xs bg-[#16231C] text-[#E8E8E8] border border-white/10 rounded-xl focus:border-[#C0FD02] focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      <ImageCropperModal
        isOpen={Boolean(cropImageSrc)}
        imageSrc={cropImageSrc || ''}
        title="Crop Public Form Banner Image"
        defaultAspect="16:9"
        maxOutputWidth={1400}
        onCancel={() => setCropImageSrc(null)}
        onError={(msg) => showToast(msg, 'error')}
        onApply={async (croppedDataUrl) => {
          setCropImageSrc(null);
          updateFormState((prev) => ({ ...prev, coverImage: croppedDataUrl }));
          const persistentUrl = await dbService.uploadMediaDataUrl(
            croppedDataUrl,
            {
              resourceType: 'form_cover',
              resourceId: form.id,
              ownerId: form.ownerId || ownerId,
            },
            !ownerId
          );
          if (persistentUrl && persistentUrl !== croppedDataUrl) {
            updateFormState((prev) => ({ ...prev, coverImage: persistentUrl }));
          }
          showToast('Cropped cover image saved and ready!', 'success');
        }}
      />
    </div>
  );
};
