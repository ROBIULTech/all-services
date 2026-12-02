import React, { useEffect, useRef, useState } from 'react';
import bwipjs from 'bwip-js';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { Download, Loader2, Printer } from 'lucide-react';
import { Order } from '../types';

export interface ServerCopyData {
  nationalId?: string;
  pin?: string;
  voterNo?: string;
  formNo?: string;
  voterArea?: string;
  name?: string;
  nameEn?: string;
  dateOfBirth?: string;
  age?: string;
  birthDay?: string;
  father?: string;
  mother?: string;
  gender?: string;
  birthPlace?: string;
  spouse?: string;
  occupation?: string;
  bloodGroup?: string;
  religion?: string;
  presentAddress?: string;
  permanentAddress?: string;
  photo?: string;
  photoDataUrl?: string;
  qr?: string;
}

function formatAddressValue(val: any): string {
  if (!val) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'object') {
    if (typeof val.addressLine === 'string' && val.addressLine.trim()) return val.addressLine.trim();
    const parts: string[] = [];
    if (val.homeOrHoldingNo || val.holding) parts.push(`বাসা/হোল্ডিংঃ ${val.homeOrHoldingNo || val.holding}`);
    if (val.additionalVillageOrRoad || val.villageOrRoad || val.village) {
      parts.push(`গ্রাম/রাস্তাঃ ${val.additionalVillageOrRoad || val.villageOrRoad || val.village}`);
    }
    if (val.additionalMouzaOrMoholla || val.mouzaOrMoholla || val.mouza) {
      parts.push(`মৌজা/মহল্লাঃ ${val.additionalMouzaOrMoholla || val.mouzaOrMoholla || val.mouza}`);
    }
    if (val.unionOrWard || val.union) parts.push(`ইউনিয়ন/ওয়ার্ডঃ ${val.unionOrWard || val.union}`);
    if (val.wardForUnionPorishod || val.ward) parts.push(`ওয়ার্ড নংঃ ${val.wardForUnionPorishod || val.ward}`);
    if (val.postOffice) parts.push(`পোষ্ট অফিসঃ ${val.postOffice}`);
    if (val.postalCode) parts.push(`পোষ্টাল কোডঃ ${val.postalCode}`);
    if (val.upozila || val.upazila) parts.push(`উপজেলাঃ ${val.upozila || val.upazila}`);
    if (val.district) parts.push(`জেলাঃ ${val.district}`);
    if (val.region) parts.push(`অঞ্চলঃ ${val.region}`);
    if (val.division) parts.push(`বিভাগঃ ${val.division}`);
    if (parts.length > 0) return parts.join(', ');
    return Object.values(val)
      .filter((v) => typeof v === 'string' && v.trim())
      .join(', ');
  }
  return String(val);
}

function normalizePhotoUrl(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:') || trimmed.startsWith('/')) return trimmed;
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return `/api/service/server-copy?photoUrl=${encodeURIComponent(trimmed)}`;
  }
  if (trimmed.startsWith('/9j/')) return `data:image/jpeg;base64,${trimmed}`;
  if (trimmed.startsWith('iVBORw0')) return `data:image/png;base64,${trimmed}`;
  return trimmed;
}

function normalizeServerCopyPayload(raw: any): ServerCopyData | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate =
    (raw.result && typeof raw.result === 'object' ? raw.result : null) ||
    (raw.data && typeof raw.data === 'object' ? raw.data : null) ||
    raw;

  if (!candidate || typeof candidate !== 'object') return null;
  if (candidate.TIN || candidate.tin || candidate.taxZone || candidate.taxCircle) {
    return null;
  }

  const nationalId = String(
    candidate.nationalId || candidate.nid || candidate.national_id || raw.nid || ''
  ).trim();
  const pin = String(candidate.pin || candidate.pinNumber || candidate.pin_no || '').trim();
  const photo = String(
    candidate.photo || candidate.image || candidate.picture || candidate.photoUrl || ''
  ).trim();
  const photoDataUrl = String(candidate.photoDataUrl || '').trim();
  const name = String(candidate.name || candidate.nameBn || candidate.name_bn || '').trim();
  const nameEn = String(candidate.nameEn || candidate.name_en || '').trim();

  if (!nationalId && !pin && !photo && !photoDataUrl && !name && !nameEn) {
    return null;
  }

  const presentAddr =
    formatAddressValue(candidate.presentAddress || candidate.present_address) ||
    formatAddressValue(candidate.nidAddressLine || candidate.address);
  const permanentAddr =
    formatAddressValue(candidate.permanentAddress || candidate.permanent_address) ||
    presentAddr;

  return {
    nationalId,
    pin,
    voterNo: String(candidate.voterNo || candidate.voter_no || candidate.voterNumber || '').trim(),
    formNo: String(candidate.formNo || candidate.form_no || candidate.formNumber || candidate.voterFormNo || '').trim(),
    voterArea: String(candidate.voterArea || candidate.voter_area || candidate.area || '').trim(),
    name,
    nameEn,
    dateOfBirth: String(candidate.dateOfBirth || candidate.dob || candidate.date_of_birth || raw.dob || '').trim(),
    age: String(candidate.age || '').trim(),
    birthDay: String(candidate.birthDay || candidate.birth_day || '').trim(),
    father: String(candidate.father || candidate.fatherName || candidate.father_name || '').trim(),
    mother: String(candidate.mother || candidate.motherName || candidate.mother_name || '').trim(),
    gender: String(candidate.gender || candidate.sex || '').trim(),
    birthPlace: String(candidate.birthPlace || candidate.birth_place || candidate.placeOfBirth || '').trim(),
    spouse: String(candidate.spouse || candidate.spouseName || candidate.spouse_name || '').trim(),
    occupation: String(candidate.occupation || candidate.profession || '').trim(),
    bloodGroup: String(candidate.bloodGroup || candidate.blood_group || '').trim(),
    religion: String(candidate.religion || '').trim(),
    presentAddress: presentAddr,
    permanentAddress: permanentAddr,
    photo,
    photoDataUrl,
    qr: String(candidate.qr || candidate.QR || candidate.qrCode || candidate.qr_code || '').trim()
  };
}

export function extractServerCopyDataFromOrder(order?: Order | null): ServerCopyData | null {
  if (!order) return null;
  const isServerCopyService =
    order.serviceId === 103 ||
    /সার্ভার\s*কপি|server\s*copy|ছবি\s*বের\s*করুন/i.test(order.serviceTitle || '');
  if (!isServerCopyService) return null;

  // 1. Check resultFile if it's a JSON data URL
  if (order.resultFile && order.resultFile.startsWith('data:application/json')) {
    try {
      const commaIdx = order.resultFile.indexOf(',');
      if (commaIdx !== -1) {
        const header = order.resultFile.slice(0, commaIdx);
        const body = order.resultFile.slice(commaIdx + 1);
        const jsonText = header.includes(';base64') ? atob(body) : decodeURIComponent(body);
        const parsed = JSON.parse(jsonText);
        const normalized = normalizeServerCopyPayload(parsed);
        if (normalized) return normalized;
      }
    } catch {
      // fallback to order.data
    }
  }

  // 2. Check order.data JSON block
  if (order.data && typeof order.data === 'string') {
    const firstBrace = order.data.indexOf('{');
    const lastBrace = order.data.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        const jsonSlice = order.data.slice(firstBrace, lastBrace + 1);
        const parsed = JSON.parse(jsonSlice);
        const normalized = normalizeServerCopyPayload(parsed);
        if (normalized) return normalized;
      } catch {
        // ignore parse error
      }
    }
  }

  return null;
}

function formatDobEnglish(dob?: string): string {
  if (!dob) return '-';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const match = dob.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) {
    const year = match[1];
    const monthIdx = parseInt(match[2], 10) - 1;
    const day = match[3].padStart(2, '0');
    if (monthIdx >= 0 && monthIdx < 12) {
      return `${day} ${months[monthIdx]} ${year}`;
    }
  }
  return dob;
}

export async function downloadServerCopyPdf(containerEl: HTMLElement, nid?: string): Promise<void> {
  if (typeof document !== 'undefined' && (document as any).fonts?.ready) {
    try {
      await (document as any).fonts.ready;
    } catch {
      // ignore
    }
  }

  const imgs = Array.from(containerEl.querySelectorAll('img'));
  await Promise.all(
    imgs.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete) return resolve();
          const timer = setTimeout(resolve, 5000);
          img.onload = () => {
            clearTimeout(timer);
            resolve();
          };
          img.onerror = () => {
            clearTimeout(timer);
            resolve();
          };
        })
    )
  );

  const canvas = await html2canvas(containerEl, {
    scale: 3,
    useCORS: true,
    allowTaint: false,
    backgroundColor: '#ffffff',
    scrollX: 0,
    scrollY: 0,
    logging: false
  });

  const imgData = canvas.toDataURL('image/png', 1.0);
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = pdf.internal.pageSize.getWidth(); // 210mm
  const pageHeight = pdf.internal.pageSize.getHeight(); // 297mm
  const marginX = 8;
  const marginY = 8;
  let targetWidth = pageWidth - marginX * 2;
  let targetHeight = (canvas.height * targetWidth) / canvas.width;
  if (targetHeight > pageHeight - marginY * 2) {
    targetHeight = pageHeight - marginY * 2;
    targetWidth = (canvas.width * targetHeight) / canvas.height;
  }
  const offsetX = (pageWidth - targetWidth) / 2;

  pdf.addImage(imgData, 'PNG', offsetX, marginY, targetWidth, targetHeight);
  const safeNid = (nid || 'server-copy').replace(/[^a-zA-Z0-9_-]/g, '');
  pdf.save(`server-copy-${safeNid}.pdf`);
}

interface ServerCopyPreviewProps {
  data: ServerCopyData;
  autoDownload?: boolean;
  onDownloadComplete?: () => void;
}

export const ServerCopyPreview: React.FC<ServerCopyPreviewProps> = ({
  data,
  autoDownload = false,
  onDownloadComplete
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [photoSrc, setPhotoSrc] = useState<string>('');
  const autoDownloadedRef = useRef(false);

  useEffect(() => {
    if (data.photoDataUrl) {
      setPhotoSrc(data.photoDataUrl);
    } else if (data.photo) {
      setPhotoSrc(normalizePhotoUrl(data.photo));
    } else {
      setPhotoSrc('');
    }
  }, [data.photoDataUrl, data.photo]);

  useEffect(() => {
    if (data.qr) {
      setQrDataUrl(data.qr);
      return;
    }
    const qrPayload = [
      data.nameEn ? `Name: ${data.nameEn}` : '',
      data.nationalId ? `NID: ${data.nationalId}` : '',
      data.pin ? `PIN: ${data.pin}` : '',
      data.dateOfBirth ? `DOB: ${data.dateOfBirth}` : ''
    ]
      .filter(Boolean)
      .join('\n') || 'NID Server Copy';

    try {
      const canvas = document.createElement('canvas');
      bwipjs.toCanvas(canvas, {
        bcid: 'qrcode',
        text: qrPayload,
        scale: 4,
        includetext: false,
        paddingwidth: 1,
        paddingheight: 1
      });
      setQrDataUrl(canvas.toDataURL('image/png'));
    } catch (err) {
      console.error('Server Copy QR generation error:', err);
      setQrDataUrl('');
    }
  }, [data.qr, data.nameEn, data.nationalId, data.pin, data.dateOfBirth]);

  const handleDownloadPdf = async () => {
    if (!containerRef.current || isGeneratingPdf) return;
    setIsGeneratingPdf(true);
    try {
      await downloadServerCopyPdf(containerRef.current, data.nationalId);
      onDownloadComplete?.();
    } catch (err: any) {
      console.error('Server Copy PDF generation failed:', err);
      alert('PDF ডাউনলোডে সমস্যা হয়েছে, অনুগ্রহ করে প্রিন্ট বাটন থেকে Save as PDF ব্যবহার করুন।');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  useEffect(() => {
    if (autoDownload && !autoDownloadedRef.current && qrDataUrl) {
      autoDownloadedRef.current = true;
      const timer = setTimeout(() => {
        handleDownloadPdf();
      }, 650);
      return () => clearTimeout(timer);
    }
  }, [autoDownload, qrDataUrl]);

  const cellStyle: React.CSSProperties = {
    border: '1px solid #e2e8f0',
    padding: '5.5px 9px',
    fontSize: '12.5px',
    lineHeight: 1.35,
    color: '#1e293b',
    verticalAlign: 'top',
    backgroundColor: '#ffffff'
  };

  const labelCellStyle: React.CSSProperties = {
    ...cellStyle,
    width: '38%',
    color: '#334155',
    fontWeight: 500
  };

  const sectionHeaderStyle: React.CSSProperties = {
    backgroundColor: '#cfe4ea',
    color: '#0f172a',
    fontWeight: 700,
    fontSize: '13.5px',
    padding: '5px 9px',
    border: '1px solid #cbd5e1',
    textAlign: 'left'
  };

  return (
    <div className="w-full flex flex-col items-center gap-4">
      <div className="no-print w-full flex flex-wrap items-center justify-between gap-2 bg-white px-4 py-3 rounded-2xl border border-slate-200 shadow-sm">
        <div className="text-xs text-slate-600 font-medium">
          অফিশিয়াল এনআইডি সার্ভার কপি প্রিভিউ — <strong className="text-slate-900">NID: {data.nationalId || 'N/A'}</strong>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            প্রিন্ট / Save PDF
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={isGeneratingPdf}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-md shadow-emerald-600/20 transition-all cursor-pointer disabled:opacity-50"
          >
            {isGeneratingPdf ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            মূল PDF ডাউনলোড করুন
          </button>
        </div>
      </div>

      <div className="w-full overflow-x-auto flex justify-center py-2">
        <div
          id="server-copy-container"
          ref={containerRef}
          className="print-card-area"
          style={{
            width: '740px',
            minHeight: '1010px',
            backgroundColor: '#ffffff',
            color: '#111827',
            fontFamily: "'Noto Sans Bengali', 'SolaimanLipi', Arial, Helvetica, sans-serif",
            boxSizing: 'border-box',
            border: '1px solid #cbd5e1',
            boxShadow: '0 6px 24px rgba(15, 23, 42, 0.08)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            overflow: 'hidden'
          }}
        >
          <div>
            {/* Top EC Header Banner */}
            <div
              style={{
                position: 'relative',
                height: '86px',
                background: 'linear-gradient(180deg, #565d4f 0%, #7d8575 45%, #3d4338 100%)',
                borderBottom: '3px solid #6b8e23',
                display: 'flex',
                alignItems: 'center',
                padding: '0 24px 0 116px',
                overflow: 'hidden'
              }}
            >
              {/* Curved white left accent behind seal */}
              <div
                style={{
                  position: 'absolute',
                  left: '-28px',
                  top: '-18px',
                  width: '132px',
                  height: '122px',
                  borderRadius: '0 60% 60% 0',
                  backgroundColor: '#f1f5f9',
                  boxShadow: 'inset -3px 0 6px rgba(0,0,0,0.18)'
                }}
              />

              {/* Circular Bangladesh Election Commission Emblem */}
              <div
                style={{
                  position: 'absolute',
                  left: '16px',
                  top: '8px',
                  width: '70px',
                  height: '70px',
                  zIndex: 2
                }}
              >
                <svg viewBox="0 0 100 100" width="70" height="70">
                  <circle cx="50" cy="50" r="47" fill="#ffffff" stroke="#166534" strokeWidth="3" />
                  <circle cx="50" cy="50" r="39" fill="none" stroke="#15803d" strokeWidth="1.5" />
                  <circle cx="50" cy="50" r="29" fill="#dc2626" />
                  {/* Stylized Bangladesh map silhouette inside emblem */}
                  <path
                    d="M47 30 L53 31 L56 36 L60 39 L58 45 L62 50 L58 55 L56 61 L59 68 L55 70 L53 63 L49 60 L45 64 L41 60 L43 53 L39 48 L41 41 L44 37 Z"
                    fill="#ffffff"
                  />
                  {/* Ballot box / small emblem accent */}
                  <rect x="44" y="45" width="10" height="8" rx="1" fill="#166534" opacity="0.85" />
                  <text
                    x="50"
                    y="19"
                    textAnchor="middle"
                    fontSize="8.5"
                    fontWeight="700"
                    fill="#14532d"
                  >
                    নির্বাচন কমিশন
                  </text>
                  <text
                    x="50"
                    y="90"
                    textAnchor="middle"
                    fontSize="9"
                    fontWeight="700"
                    fill="#14532d"
                  >
                    বাংলাদেশ
                  </text>
                </svg>
              </div>

              <div style={{ position: 'relative', zIndex: 2 }}>
                <div
                  style={{
                    color: '#ffffff',
                    fontSize: '21px',
                    fontWeight: 700,
                    lineHeight: 1.2,
                    textShadow: '0 1px 3px rgba(0,0,0,0.45)'
                  }}
                >
                  Bangladesh Election Commission
                </div>
                <div
                  style={{
                    color: '#fde047',
                    fontSize: '14.5px',
                    fontWeight: 600,
                    marginTop: '3px',
                    textShadow: '0 1px 2px rgba(0,0,0,0.45)'
                  }}
                >
                  National Identity Registration Wing (NIDW)
                </div>
              </div>
            </div>

            {/* Search Category Bar Matching Official Server Copy Layout */}
            <div
              style={{
                position: 'relative',
                padding: '10px 20px 12px',
                borderBottom: '1px solid #f1f5f9'
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  right: '18px',
                  top: '8px',
                  backgroundColor: '#1d6fe5',
                  color: '#ffffff',
                  fontSize: '11px',
                  fontWeight: 600,
                  padding: '4px 10px',
                  borderRadius: '3px'
                }}
              >
                Home
              </div>

              <div style={{ textAlign: 'center', marginTop: '2px' }}>
                <div style={{ color: '#db2777', fontSize: '12.5px', fontWeight: 500 }}>
                  Select Your Search Category
                </div>
                <div
                  style={{
                    display: 'inline-flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: '2px',
                    marginTop: '4px',
                    fontSize: '11px',
                    color: '#15803d'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span
                      style={{
                        width: '10px',
                        height: '10px',
                        borderRadius: '50%',
                        border: '2px solid #2563eb',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center'
                      }}
                    >
                      <span
                        style={{
                          width: '4px',
                          height: '4px',
                          borderRadius: '50%',
                          backgroundColor: '#2563eb'
                        }}
                      />
                    </span>
                    <span>Search By NID / Voter No.</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span
                      style={{
                        width: '10px',
                        height: '10px',
                        borderRadius: '50%',
                        border: '1.5px solid #94a3b8',
                        display: 'inline-block'
                      }}
                    />
                    <span>Search By Form No.</span>
                  </div>
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '10px',
                    marginTop: '8px'
                  }}
                >
                  <span style={{ color: '#dc2626', fontSize: '11.5px', fontWeight: 500 }}>
                    NID or Voter No*
                  </span>
                  <div
                    style={{
                      width: '120px',
                      height: '24px',
                      border: '1px solid #cbd5e1',
                      borderRadius: '3px',
                      padding: '0 8px',
                      display: 'flex',
                      alignItems: 'center',
                      fontSize: '11px',
                      color: '#94a3b8',
                      backgroundColor: '#ffffff'
                    }}
                  >
                    NID
                  </div>
                  <div
                    style={{
                      backgroundColor: '#16a34a',
                      color: '#ffffff',
                      fontSize: '11px',
                      fontWeight: 600,
                      padding: '4px 10px',
                      borderRadius: '3px'
                    }}
                  >
                    Submit
                  </div>
                </div>
              </div>
            </div>

            {/* Main Content: Left Photo + QR, Right Data Tables */}
            <div
              style={{
                display: 'flex',
                gap: '20px',
                padding: '18px 26px 14px',
                alignItems: 'flex-start'
              }}
            >
              {/* Left Sidebar */}
              <div
                style={{
                  width: '170px',
                  flexShrink: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  textAlign: 'center',
                  paddingTop: '4px'
                }}
              >
                <div
                  style={{
                    width: '132px',
                    height: '156px',
                    border: '1px solid #cbd5e1',
                    backgroundColor: '#f8fafc',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden'
                  }}
                >
                  {photoSrc ? (
                    <img
                      src={photoSrc}
                      alt="Citizen Photo"
                      crossOrigin="anonymous"
                      style={{
                        width: '100%',
                        height: '100%',
                        objectFit: 'cover'
                      }}
                    />
                  ) : (
                    <span style={{ fontSize: '11px', color: '#94a3b8' }}>No Photo</span>
                  )}
                </div>

                {data.nameEn && (
                  <div
                    style={{
                      marginTop: '8px',
                      fontSize: '12.5px',
                      fontWeight: 500,
                      color: '#1e293b',
                      wordBreak: 'break-word'
                    }}
                  >
                    {data.nameEn}
                  </div>
                )}

                <div style={{ marginTop: '14px' }}>
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="NID QR Code"
                      style={{ width: '124px', height: '124px', display: 'block' }}
                    />
                  ) : (
                    <div
                      style={{
                        width: '124px',
                        height: '124px',
                        border: '1px solid #e2e8f0',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '10px',
                        color: '#94a3b8'
                      }}
                    >
                      QR
                    </div>
                  )}
                </div>
              </div>

              {/* Right Data Table */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <tbody>
                    {/* Section 1: National Identity Info */}
                    <tr>
                      <th colSpan={2} style={sectionHeaderStyle}>
                        জাতীয় পরিচিতি তথ্য
                      </th>
                    </tr>
                    <tr>
                      <td style={labelCellStyle}>জাতীয় পরিচয় পত্র নম্বর</td>
                      <td style={{ ...cellStyle, fontWeight: 600 }}>{data.nationalId || '-'}</td>
                    </tr>
                    <tr>
                      <td style={labelCellStyle}>পিন নম্বর</td>
                      <td style={cellStyle}>{data.pin || '-'}</td>
                    </tr>
                    <tr>
                      <td style={labelCellStyle}>ভোটার নম্বর</td>
                      <td style={cellStyle}>{data.voterNo || '-'}</td>
                    </tr>
                    <tr>
                      <td style={labelCellStyle}>ভোটার ফর্ম নম্বর</td>
                      <td style={cellStyle}>{data.formNo || '-'}</td>
                    </tr>
                    <tr>
                      <td style={labelCellStyle}>ভোটার এলাকা</td>
                      <td style={cellStyle}>{data.voterArea || '-'}</td>
                    </tr>

                    {/* Section 2: Personal Info */}
                    <tr>
                      <th colSpan={2} style={sectionHeaderStyle}>
                        ব্যক্তিগত তথ্য
                      </th>
                    </tr>
                    <tr>
                      <td style={labelCellStyle}>নাম (বাংলা)</td>
                      <td style={{ ...cellStyle, fontWeight: 700 }}>{data.name || '-'}</td>
                    </tr>
                    <tr>
                      <td style={labelCellStyle}>নাম (ইংরেজি)</td>
                      <td style={cellStyle}>{data.nameEn || '-'}</td>
                    </tr>
                    <tr>
                      <td style={labelCellStyle}>জন্ম তারিখ</td>
                      <td style={cellStyle}>{formatDobEnglish(data.dateOfBirth)}</td>
                    </tr>
                    {data.age && (
                      <tr>
                        <td style={labelCellStyle}>বয়স</td>
                        <td style={cellStyle}>{data.age}</td>
                      </tr>
                    )}
                    {data.birthDay && (
                      <tr>
                        <td style={labelCellStyle}>জন্মবার</td>
                        <td style={cellStyle}>{data.birthDay}</td>
                      </tr>
                    )}
                    <tr>
                      <td style={labelCellStyle}>পিতার নাম</td>
                      <td style={cellStyle}>{data.father || '-'}</td>
                    </tr>
                    <tr>
                      <td style={labelCellStyle}>মাতার নাম</td>
                      <td style={cellStyle}>{data.mother || '-'}</td>
                    </tr>

                    {/* Section 3: Other Info */}
                    <tr>
                      <th colSpan={2} style={sectionHeaderStyle}>
                        অন্যান্য তথ্য
                      </th>
                    </tr>
                    <tr>
                      <td style={labelCellStyle}>লিঙ্গ</td>
                      <td style={cellStyle}>{data.gender || '-'}</td>
                    </tr>
                    <tr>
                      <td style={labelCellStyle}>জন্মস্থান</td>
                      <td style={cellStyle}>{data.birthPlace || '-'}</td>
                    </tr>
                    <tr>
                      <td style={labelCellStyle}>স্বামী/স্ত্রীর নাম</td>
                      <td style={cellStyle}>{data.spouse || '-'}</td>
                    </tr>
                    <tr>
                      <td style={labelCellStyle}>পেশা</td>
                      <td style={cellStyle}>{data.occupation || '-'}</td>
                    </tr>
                    {data.bloodGroup && (
                      <tr>
                        <td style={labelCellStyle}>রক্তের গ্রুপ</td>
                        <td style={cellStyle}>{data.bloodGroup}</td>
                      </tr>
                    )}
                    {data.religion && (
                      <tr>
                        <td style={labelCellStyle}>ধর্ম</td>
                        <td style={cellStyle}>{data.religion}</td>
                      </tr>
                    )}

                    {/* Section 4: Present Address */}
                    <tr>
                      <th colSpan={2} style={sectionHeaderStyle}>
                        বর্তমান ঠিকানা
                      </th>
                    </tr>
                    <tr>
                      <td colSpan={2} style={{ ...cellStyle, lineHeight: 1.45 }}>
                        {data.presentAddress || '-'}
                      </td>
                    </tr>

                    {/* Section 5: Permanent Address */}
                    <tr>
                      <th colSpan={2} style={sectionHeaderStyle}>
                        স্থায়ী ঠিকানা
                      </th>
                    </tr>
                    <tr>
                      <td colSpan={2} style={{ ...cellStyle, lineHeight: 1.45 }}>
                        {data.permanentAddress || '-'}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Official Footer Notice */}
          <div
            style={{
              padding: '14px 28px 22px',
              textAlign: 'center'
            }}
          >
            <div style={{ color: '#dc2626', fontSize: '12px', fontWeight: 500, lineHeight: 1.4 }}>
              উপরে প্রদর্শিত তথ্যসমূহ জাতীয় পরিচয়পত্র সংশ্লিষ্ট, ভোটার তালিকার সাথে সরাসরি সম্পর্কযুক্ত নয়
            </div>
            <div style={{ color: '#111827', fontSize: '12px', fontWeight: 500, marginTop: '3px', lineHeight: 1.4 }}>
              This is Software Generated Report From Bangladesh Election Commission, Signature &amp; Seal Aren&apos;t Required.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
