import React, { useEffect, useState } from 'react';
import { FormResponse, EventForm } from '../types';
import { generateQRCode } from '../lib/qr';
import {
  Calendar,
  MapPin,
  CheckCircle2,
  Share2,
  Ticket,
  Sparkles,
  Printer,
  MailCheck
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { useToast } from '../context/ToastContext';

interface TicketPassProps {
  response: FormResponse;
  form?: EventForm | null;
  onClose?: () => void;
  onRegisterAnother?: () => void;
}

export const TicketPass: React.FC<TicketPassProps> = ({
  response,
  form,
  onRegisterAnother,
}) => {
  const { showToast } = useToast();
  const [qrCodeUrl, setQrCodeUrl] = useState<string>('');

  useEffect(() => {
    const qrPayload = JSON.stringify({
      ref: response.reference,
      formId: response.formId,
      name: response.fullName,
      email: response.email,
    });
    generateQRCode(qrPayload).then((url) => setQrCodeUrl(url));
  }, [response]);

  const handlePrint = () => {
    window.print();
  };

  const handleAddToCalendar = () => {
    const title = response.formTitle;
    const location = form?.eventLocation || '';
    const description = form?.description || `Registration pass: ${response.reference}`;
    const startDate = form?.eventDate ? new Date(form.eventDate) : new Date();
    const endDate = new Date(startDate.getTime() + 2 * 60 * 60 * 1000);

    const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
    const formatICSDate = (d: Date) =>
      `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;

    const icsContent = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//EventForm//Event Pass//EN',
      'BEGIN:VEVENT',
      `UID:${response.reference}@eventform.io`,
      `DTSTAMP:${formatICSDate(new Date())}`,
      `DTSTART:${formatICSDate(startDate)}`,
      `DTEND:${formatICSDate(endDate)}`,
      `SUMMARY:${title}`,
      `DESCRIPTION:${description.replace(/\n/g, '\\n')}`,
      `LOCATION:${location.replace(/\n/g, '\\n')}`,
      'STATUS:CONFIRMED',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${response.formSlug || 'event'}-pass.ics`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleShare = async () => {
    const shareText = `Here is my confirmed event pass for ${response.formTitle} (Reference: ${response.reference})!`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: response.formTitle,
          text: shareText,
          url: window.location.href,
        });
      } catch {
        // User cancelled native share
      }
    } else {
      navigator.clipboard.writeText(shareText);
      showToast('Event ticket reference copied to clipboard!', 'success');
    }
  };

  const hasCover = !!form?.coverImage;

  return (
    <div className="max-w-xl mx-auto my-4 sm:my-6 p-1 sm:p-4 text-slate-900 font-sans">
      {/* Success & Email Notification */}
      <div className="mb-6 bg-white border border-slate-200/80 rounded-3xl p-5 sm:p-6 text-center shadow-md">
        <div className="inline-flex items-center justify-center w-12 h-12 bg-[#0A140F] text-[#C0FD02] border border-[#C0FD02]/60 rounded-2xl mb-3 shadow-xs">
          <CheckCircle2 className="w-7 h-7" />
        </div>
        <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
          Registration Confirmed!
        </h2>
        <p className="text-slate-600 text-xs sm:text-sm mt-1 max-w-md mx-auto leading-relaxed">
          {form?.confirmationMessage ||
            'Your registration has been successfully received. Present this digital pass or QR code at entry.'}
        </p>

        {/* Confirmation Email Badge & WhatsApp Group Link */}
        <div className="mt-4 pt-3 border-t border-slate-200/80 flex flex-col items-center gap-2.5">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 px-4 py-2 rounded-xl">
            <MailCheck className="w-4 h-4 text-[#84CC16] shrink-0" />
            <span>
              Confirmation email dispatched to <strong className="text-slate-900">{response.email}</strong>
            </span>
          </div>

          {form?.whatsappLink && (
            <a
              href={form.whatsappLink}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 px-6 py-3 bg-[#25D366] hover:brightness-105 text-white font-black text-xs sm:text-sm rounded-2xl shadow-md transition"
            >
              <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.096 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z"/>
              </svg>
              <span>Join Official WhatsApp Community</span>
            </a>
          )}
        </div>
      </div>

      {/* The Ticket Pass Card */}
      <div
        id="printable-ticket"
        className="bg-white rounded-3xl shadow-xl border border-slate-200/90 overflow-hidden relative text-slate-900"
      >
        {/* Top Header Banner */}
        <div className="relative overflow-hidden bg-[#0A140F] border-b border-slate-900/10 text-white">
          {hasCover && (
            <div className="relative w-full h-40 sm:h-48 overflow-hidden">
              <img
                src={form!.coverImage}
                alt={response.formTitle}
                className="w-full h-full object-cover object-center block"
              />
              <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#0A140F] to-transparent pointer-events-none" />
            </div>
          )}

          <div className="p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-black uppercase tracking-wider bg-[#C0FD02] text-[#0A140F] shadow-xs">
                <Ticket className="w-3.5 h-3.5" />
                OFFICIAL EVENT PASS
              </span>
              <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-white/10 border border-white/20 text-[#C0FD02]">
                {response.status}
              </span>
            </div>

            <h3 className="text-xl sm:text-2xl font-black tracking-tight mb-2.5 leading-snug text-white">
              {response.formTitle}
            </h3>

            <div className="flex flex-col gap-1.5 text-xs font-medium text-slate-300">
              {form?.eventDate && (
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 shrink-0 text-[#C0FD02]" />
                  <span>
                    {new Date(form.eventDate).toLocaleString('en-US', {
                      dateStyle: 'full',
                      timeStyle: 'short',
                    })}
                  </span>
                </div>
              )}
              {form?.eventLocation && (
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 shrink-0 text-[#C0FD02]" />
                  <span>{form.eventLocation}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Perforated ticket punch divider */}
        <div className="relative h-6 bg-slate-100 flex items-center justify-between px-3 border-y border-dashed border-slate-300">
          <div className="w-5 h-5 rounded-full bg-[#F8FAF9] -ml-5.5 border-r border-slate-300" />
          <div className="text-[11px] font-mono font-black tracking-widest text-slate-900 uppercase">
            REF: {response.reference}
          </div>
          <div className="w-5 h-5 rounded-full bg-[#F8FAF9] -mr-5.5 border-l border-slate-300" />
        </div>

        {/* Ticket Body */}
        <div className="p-6 grid grid-cols-1 sm:grid-cols-3 gap-6 items-center bg-white text-slate-900">
          {/* Attendee Details */}
          <div className="sm:col-span-2 space-y-3.5">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                Attendee Name
              </div>
              <div className="text-lg font-black text-slate-900">
                {response.fullName && response.fullName !== 'Attendee'
                  ? response.fullName
                  : (Object.entries(response.answers || {}).find(
                      ([, v]) => typeof v === 'string' && v.length > 2 && !v.includes('@') && !v.startsWith('+') && !/^\d+$/.test(v) && v !== 'Yes' && v !== 'No'
                    )?.[1] as string || 'Attendee')}
              </div>
            </div>

            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                Email
              </div>
              <div className="text-xs font-semibold text-slate-700 truncate">{response.email}</div>
            </div>

            {response.phone && (
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                  Contact Phone
                </div>
                <div className="text-xs font-semibold text-slate-700">{response.phone}</div>
              </div>
            )}

            {(() => {
              const church =
                response.answers?.['Church / Ministry'] ||
                response.answers?.['q-ministry'] ||
                Object.entries(response.answers || {}).find(
                  ([k, v]) => (k.toLowerCase().includes('church') || k.toLowerCase().includes('ministry')) && typeof v === 'string'
                )?.[1];

              return church ? (
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                    Church / Ministry Affiliation
                  </div>
                  <div className="text-xs font-semibold text-slate-900">{church}</div>
                </div>
              ) : null;
            })()}

            {response.parent_registration_id && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs">
                <span className="font-bold text-[#65A30D] block">Child / Dependent Pass</span>
                <span>
                  Linked under Parent Account: <strong className="font-mono text-slate-900">{response.parent_registration_id}</strong>
                </span>
              </div>
            )}

            <div className="pt-2 flex items-center gap-2 text-xs text-slate-500 font-medium">
              <Sparkles className="w-3.5 h-3.5 text-[#84CC16]" />
              <span>Registered {new Date(response.createdAt).toLocaleDateString()}</span>
            </div>
          </div>

          {/* QR Code Container */}
          <div className="flex flex-col items-center justify-center p-3 bg-slate-50 rounded-2xl border border-slate-200">
            {qrCodeUrl ? (
              <img
                src={qrCodeUrl}
                alt={`QR code for ${response.reference}`}
                className="w-32 h-32 sm:w-36 sm:h-36 rounded-xl object-contain shadow-xs bg-white p-1.5 border border-slate-200"
              />
            ) : (
              <div className="w-32 h-32 bg-slate-200 animate-pulse rounded-xl flex items-center justify-center text-xs text-slate-500">
                Generating QR...
              </div>
            )}
            <span className="mt-2 text-[11px] font-mono font-black text-slate-900 tracking-wider">
              {response.reference}
            </span>
            <span className="text-[9px] text-slate-500 text-center font-medium">Scan at entry desk</span>
          </div>
        </div>

        {/* Footer Notice */}
        <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
          <BrandLogo variant="light" size="sm" />
          <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
            Non-Transferable
          </span>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="mt-6 flex flex-wrap gap-2.5 justify-center">
        <button
          onClick={handlePrint}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#C0FD02] hover:brightness-95 text-[#0A140F] rounded-xl text-xs font-black shadow-sm transition cursor-pointer"
        >
          <Printer className="w-4 h-4" />
          Print / Save Pass
        </button>

        <button
          onClick={handleAddToCalendar}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-xl text-xs font-bold transition cursor-pointer shadow-xs"
        >
          <Calendar className="w-4 h-4 text-[#65A30D]" />
          Add to Calendar (.ics)
        </button>

        <button
          onClick={handleShare}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-xl text-xs font-bold transition cursor-pointer shadow-xs"
        >
          <Share2 className="w-4 h-4 text-[#65A30D]" />
          Share Pass
        </button>

        {onRegisterAnother && (
          <button
            onClick={onRegisterAnother}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-xl text-xs font-bold transition cursor-pointer shadow-xs"
          >
            Register Another Person
          </button>
        )}
      </div>
    </div>
  );
};
