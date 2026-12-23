import React, { useState } from 'react';
import { API_URL } from '../config';
import { X, MapPin, Phone, MessageSquare, CheckCircle, Shield, User, Send, ExternalLink } from 'lucide-react';
import { MapContainer, TileLayer, Marker } from 'react-leaflet';
import L from 'leaflet';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
});

function hasValidCoords(lat, lng) {
  if (lat === null || lat === undefined || lng === null || lng === undefined) return false;
  if (typeof lat === 'string' && lat.trim() === '') return false;
  if (typeof lng === 'string' && lng.trim() === '') return false;
  const nLat = Number(lat);
  const nLng = Number(lng);
  return Number.isFinite(nLat) && Number.isFinite(nLng) && nLat >= -90 && nLat <= 90 && nLng >= -180 && nLng <= 180;
}

export default function RoomDetailModal({ room, isOpen, onClose, user, onSendInquiry }) {
  const [messageText, setMessageText] = useState('');
  const [phoneInput, setPhoneInput] = useState(user?.phone || '');
  const [sending, setSending] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [reportReason, setReportReason] = useState('');
  const [reporting, setReporting] = useState(false);
  const [reportResult, setReportResult] = useState(null);

  const getToken = () => {
    try {
      return localStorage.getItem('dhangadhi_token') || null;
    } catch (e) {
      return null;
    }
  };

  if (!isOpen || !room) return null;

  const photos = room.photos && room.photos.length > 0 ? room.photos : ['https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=800&q=80'];

  const VERIFICATION_STYLES = {
    Pending: { label: 'Pending Verification', color: 'bg-amber-500 text-white' },
    Verified: { label: 'Verified', color: 'bg-emerald-500 text-white' },
    Rejected: { label: 'Rejected', color: 'bg-red-500 text-white' },
    'Under Review': { label: 'Under Review', color: 'bg-blue-500 text-white' }
  };
  const AVAILABILITY_STYLES = {
    Available: 'bg-emerald-500 text-white',
    Rented: 'bg-amber-500 text-white'
  };
  const verification = VERIFICATION_STYLES[room.verification_status] || VERIFICATION_STYLES.Pending;
  const verificationLabel = verification.label;
  const verificationColor = verification.color;
  const availabilityColor = AVAILABILITY_STYLES[room.availability_status] || AVAILABILITY_STYLES.Available;

  const handleInquirySubmit = async (e) => {
    e.preventDefault();
    if (!user) {
      alert('Please login first to send an inquiry message to the Gharbeti.');
      return;
    }
    setSending(true);
    try {
      await onSendInquiry({
        roomId: room.id,
        message: messageText,
        phone: phoneInput
      });
      setSuccessMsg('Inquiry sent successfully to Gharbeti!');
      setMessageText('');
      setTimeout(() => {
        setSuccessMsg('');
      }, 3000);
    } catch (err) {
      alert(err.message || 'Failed to send inquiry');
    } finally {
      setSending(false);
    }
  };

  const handleReportSubmit = async (e) => {
    e.preventDefault();
    if (!reportReason) return;
    setReporting(true);
    setReportResult(null);
    try {
      const token = getToken();
      const res = await fetch(`${API_URL}/api/rooms/${room.id}/report`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ reason: reportReason })
      });
      const data = await res.json();
      if (res.status === 409) {
        setReportResult({ type: 'error', message: data.error || 'You have already reported this listing.' });
        return;
      }
      if (res.status === 429) {
        setReportResult({ type: 'error', message: data.error || 'Too many reports. Please try again later.' });
        return;
      }
      if (!res.ok) throw new Error(data.error || 'Report failed');
      setReportResult({ type: 'success', message: data.message || 'Listing reported successfully.' });
      setReportReason('');
    } catch (err) {
      setReportResult({ type: 'error', message: err.message || 'Failed to submit report' });
    } finally {
      setReporting(false);
    }
  };

  const rawLandlordPhone = room.gharbeti_phone ? String(room.gharbeti_phone).trim() : '';
  const normalizedLandlordPhone = rawLandlordPhone.replace(/^\+977/, '');
  const hasValidLandlordPhone = /^9[78]\d{8}$/.test(normalizedLandlordPhone);
  const cleanLandlordPhone = normalizedLandlordPhone.replace(/\D/g, '');
  const whatsappUrl = hasValidLandlordPhone
    ? `https://wa.me/977${cleanLandlordPhone}?text=Hello%20${encodeURIComponent(room.gharbeti_name || 'Gharbeti')},%20I%20saw%20your%20room%20"${encodeURIComponent(room.title)}"%20on%20Dhangadhi%20Ko%20Kotha%20(NPR%20${room.rent}/mo).%20Is%20it%20available?`
    : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden border border-gray-100 my-8 max-h-[90vh] flex flex-col animate-in fade-in zoom-in duration-200">
        
        {/* Header */}
        <div className="bg-white px-6 py-4 border-b border-gray-100 flex items-center justify-between sticky top-0 z-10">
          <div>
            <div className="flex items-center space-x-2 text-xs text-red-600 font-bold">
              <MapPin className="w-3.5 h-3.5" />
              <span>{room.tole_area}, Dhangadhi</span>
            </div>
            <h2 className="text-lg font-bold text-gray-900">{room.title}</h2>
          </div>
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-gray-600 rounded-full hover:bg-gray-100">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto space-y-6">
          {/* Photos */}
          <div>
            <div className="h-64 sm:h-80 rounded-2xl overflow-hidden bg-gray-100 shadow-inner mb-3">
              <img
                src={photos[activePhotoIdx]}
                alt={room.title}
                className="w-full h-full object-cover"
              />
            </div>
            {photos.length > 1 && (
              <div className="flex space-x-2 overflow-x-auto pb-1">
                {photos.map((p, idx) => (
                  <button
                    key={idx}
                    onClick={() => setActivePhotoIdx(idx)}
                    className={`w-16 h-16 rounded-xl overflow-hidden border-2 transition-all ${activePhotoIdx === idx ? 'border-red-600 scale-105' : 'border-transparent opacity-70'}`}
                  >
                    <img src={p} alt="" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Left 2 cols: Details */}
            <div className="md:col-span-2 space-y-6">
              <div className="flex items-center justify-between bg-red-50 p-4 rounded-2xl border border-red-100">
                <div>
                  <span className="text-xs text-red-600 font-semibold block">Monthly Rent</span>
                  <span className="text-2xl font-black text-gray-900">
                    NPR {room.rent.toLocaleString()} <span className="text-xs font-normal text-gray-500">/ month</span>
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-xs text-gray-500 block font-medium">Verification</span>
                  <span className={`px-3 py-1 rounded-full text-xs font-bold inline-block mt-1 ${verificationColor}`}>
                    {verificationLabel}
                  </span>
                </div>
                <div className="text-right mt-1">
                  <span className="text-xs text-gray-500 block font-medium">Availability</span>
                  <span className={`px-3 py-1 rounded-full text-xs font-bold inline-block mt-1 ${availabilityColor}`}>
                    {room.availability_status || 'Available'}
                  </span>
                </div>
              </div>

              <div>
                <h4 className="text-sm font-bold text-gray-900 mb-2">Room Type & Specifications</h4>
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-gray-50 p-3 rounded-xl border border-gray-100">
                    <span className="text-[10px] text-gray-400 font-semibold uppercase block">Type</span>
                    <span className="text-sm font-bold text-gray-800">{room.room_type || 'Single Room'}</span>
                  </div>
                  <div className="bg-gray-50 p-3 rounded-xl border border-gray-100">
                    <span className="text-[10px] text-gray-400 font-semibold uppercase block">Location / Tole</span>
                    <span className="text-sm font-bold text-gray-800">{room.tole_area}, Dhangadhi</span>
                  </div>
                </div>
              </div>

              <div>
                <h4 className="text-sm font-bold text-gray-900 mb-2">Description</h4>
                <p className="text-sm text-gray-600 leading-relaxed bg-gray-50 p-4 rounded-2xl border border-gray-100">
                  {room.description || 'No detailed description provided by the landlord.'}
                </p>
              </div>

              {room.amenities && room.amenities.length > 0 && (
                <div>
                  <h4 className="text-sm font-bold text-gray-900 mb-2">Amenities & Facilities</h4>
                  <div className="flex flex-wrap gap-2">
                    {room.amenities.map((amenity, idx) => (
                      <span key={idx} className="bg-red-50 text-red-700 px-3 py-1 rounded-xl text-xs font-semibold flex items-center space-x-1">
                        <CheckCircle className="w-3.5 h-3.5 text-red-600" />
                        <span>{amenity}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {hasValidCoords(room.latitude, room.longitude) && (
                <div className="space-y-2 pt-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-gray-900">Map Location & Directions</h4>
                    <a
                      href={`https://www.google.com/maps?q=${Number(room.latitude)},${Number(room.longitude)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-bold text-red-600 hover:underline flex items-center space-x-1"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open Directions</span>
                    </a>
                  </div>
                  <div className="h-48 rounded-2xl overflow-hidden border border-gray-200 z-0">
                    <MapContainer center={[Number(room.latitude), Number(room.longitude)]} zoom={15} style={{ height: '100%', width: '100%' }}>
                      <TileLayer
                        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                      />
                      <Marker position={[Number(room.latitude), Number(room.longitude)]} />
                    </MapContainer>
                  </div>
                </div>
              )}
            </div>

            {/* Right col: Gharbeti Contact & Actions */}
            <div className="space-y-4">
              <div className="bg-gray-50 p-5 rounded-2xl border border-gray-200">
                <div className="flex items-center space-x-3 mb-4">
                  <div className="w-12 h-12 rounded-full bg-red-100 text-red-700 flex items-center justify-center font-bold text-lg">
                    {room.gharbeti_name ? room.gharbeti_name.charAt(0).toUpperCase() : 'G'}
                  </div>
                  <div>
                    <span className="text-[10px] text-gray-400 font-bold uppercase tracking-wider block">Gharbeti (Landlord)</span>
                    <h4 className="font-bold text-gray-900 text-sm">{room.gharbeti_name || 'Landlord'}</h4>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {hasValidLandlordPhone ? (
                    <>
                      {/* Call Button */}
                      <a
                        href={`tel:${cleanLandlordPhone}`}
                        className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-2.5 px-4 rounded-xl text-xs transition-all flex items-center justify-center space-x-2 shadow-sm"
                      >
                        <Phone className="w-4 h-4" />
                        <span>Call Landlord</span>
                      </a>

                      {/* WhatsApp Button */}
                      <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full bg-green-500 hover:bg-green-600 text-white font-semibold py-2.5 px-4 rounded-xl text-xs transition-all flex items-center justify-center space-x-2 shadow-sm"
                      >
                        <ExternalLink className="w-4 h-4" />
                        <span>Chat on WhatsApp</span>
                      </a>
                    </>
                  ) : (
                    <div className="bg-blue-50 border border-blue-200 p-3 rounded-xl text-xs text-blue-800 text-center leading-relaxed">
                      The landlord has not shared a phone number. Please use the <strong>Send Inquiry Message</strong> form below to contact them directly.
                    </div>
                  )}

                  {/* Safety Notice */}
                  <div className="bg-amber-50 border border-amber-200 p-2.5 rounded-xl">
                    <p className="text-[11px] text-amber-800 font-medium leading-relaxed">
                      ⚠️ Kotha naheri eSewa/Khalti bata advance paisa napathaunu hola. Always visit the room in Dhangadhi first.
                    </p>
                  </div>
                </div>
              </div>

              {/* Send Inquiry Form */}
              <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
                <h4 className="text-xs font-bold text-gray-900 uppercase tracking-wider mb-3 flex items-center space-x-1.5">
                  <MessageSquare className="w-4 h-4 text-red-600" />
                  <span>Send Inquiry Message</span>
                </h4>

                {successMsg && (
                  <div className="mb-3 bg-emerald-50 text-emerald-700 p-2.5 rounded-xl text-xs font-semibold text-center">
                    {successMsg}
                  </div>
                )}

                <form onSubmit={handleInquirySubmit} className="space-y-3">
                  <div>
                    <textarea
                      required
                      rows={3}
                      value={messageText}
                      onChange={(e) => setMessageText(e.target.value)}
                      placeholder="Hi, I am interested in your room. Is it still available? When can I visit?"
                      className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-red-500"
                    />
                  </div>

                  <div>
                    <input
                      type="text"
                      required
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder="Your Phone Number"
                      className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-red-500"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={sending}
                    className="w-full bg-red-600 hover:bg-red-700 text-white font-semibold py-2.5 rounded-xl text-xs transition-all shadow-sm flex items-center justify-center space-x-1.5 disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{sending ? 'Sending...' : 'Send Message'}</span>
                  </button>
                </form>
              </div>

              {/* Report Listing Form */}
              <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
                <h4 className="text-xs font-bold text-gray-900 uppercase tracking-wider mb-3 flex items-center space-x-1.5">
                  <Shield className="w-4 h-4 text-amber-600" />
                  <span>Report Listing</span>
                </h4>

                {reportResult && (
                  <div className={`mb-3 p-2.5 rounded-xl text-xs font-semibold text-center ${reportResult.type === 'success' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>
                    {reportResult.message}
                  </div>
                )}

                <form onSubmit={handleReportSubmit} className="space-y-2.5">
                  <div>
                    <select
                      value={reportReason}
                      onChange={(e) => setReportReason(e.target.value)}
                      className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-amber-500"
                    >
                      <option value="">Select a reason</option>
                      <option value="Fake photo or details">Fake photo or details</option>
                      <option value="Asked advance money">Asked advance money</option>
                      <option value="Broker pretending to be owner">Broker pretending to be owner</option>
                      <option value="Already rented">Already rented</option>
                    </select>
                  </div>

                  <button
                    type="submit"
                    disabled={reporting || !reportReason}
                    className="w-full bg-amber-500 hover:bg-amber-600 text-white font-semibold py-2.5 rounded-xl text-xs transition-all shadow-sm disabled:opacity-50 flex items-center justify-center space-x-1.5"
                  >
                    <Shield className="w-3.5 h-3.5" />
                    <span>{reporting ? 'Reporting...' : 'Submit Report'}</span>
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
