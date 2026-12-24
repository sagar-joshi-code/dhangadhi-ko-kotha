import React, { useState, useEffect } from 'react';
import { API_URL } from '../config';
import { Shield, Trash2, MapPin, Home, AlertTriangle, List, CheckCircle2, RefreshCw, X, Clock, User, Phone, Droplets, Zap, Calendar, Image as ImageIcon } from 'lucide-react';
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

const VERIFICATION_STYLES = {
  Pending: { label: 'Pending', color: 'bg-amber-100 text-amber-800 border-amber-200' },
  Verified: { label: 'Verified', color: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  Rejected: { label: 'Rejected', color: 'bg-red-100 text-red-800 border-red-200' },
  'Under Review': { label: 'Under Review', color: 'bg-blue-100 text-blue-800 border-blue-200' }
};
const AVAILABILITY_STYLES = {
  Available: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  Rented: 'bg-amber-100 text-amber-800 border-amber-200'
};
const REPORT_STATUS_STYLES = {
  pending: 'bg-amber-100 text-amber-800 border-amber-200',
  reviewed: 'bg-blue-100 text-blue-800 border-blue-200',
  'under-review': 'bg-blue-100 text-blue-800 border-blue-200',
  dismissed: 'bg-gray-100 text-gray-700 border-gray-200',
  resolved: 'bg-emerald-100 text-emerald-800 border-emerald-200'
};

function hasValidCoords(lat, lng) {
  if (lat === null || lat === undefined || lng === null || lng === undefined) return false;
  if (typeof lat === 'string' && lat.trim() === '') return false;
  if (typeof lng === 'string' && lng.trim() === '') return false;
  const nLat = Number(lat);
  const nLng = Number(lng);
  return Number.isFinite(nLat) && Number.isFinite(nLng) && nLat >= -90 && nLat <= 90 && nLng >= -180 && nLng <= 180;
}

function formatDate(value) {
  if (!value) return 'N/A';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'N/A';
  return d.toLocaleString();
}

function StatusBadge({ children, className }) {
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${className}`}>{children}</span>;
}

export default function AdminDashboard({ user, token }) {
  const [rooms, setRooms] = useState([]);
  const [reports, setReports] = useState([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [loadingReports, setLoadingReports] = useState(false);
  const [activeTab, setActiveTab] = useState('pending');
  const [feedback, setFeedback] = useState(null); // {type:'success'|'error', message}
  const [busyKey, setBusyKey] = useState(''); // e.g. room-1-approve
  const [confirmAction, setConfirmAction] = useState(null); // {type:'room'|'report', id, action, label}
  const [reportNotes, setReportNotes] = useState({});

  useEffect(() => {
    fetchAllRooms();
    fetchAllReports();
  }, []);

  const authHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

  const showFeedback = (type, message) => {
    setFeedback({ type, message });
    window.clearTimeout(showFeedback._t);
    showFeedback._t = window.setTimeout(() => setFeedback(null), 4000);
  };

  const fetchAllRooms = async () => {
    setLoadingRooms(true);
    try {
      const res = await fetch(`${API_URL}/api/admin/rooms`, { headers: { Authorization: `Bearer ${token}` } });
      const text = await res.text();
      const data = text ? JSON.parse(text) : [];
      if (!res.ok) throw new Error(data.error || 'Failed to fetch rooms');
      setRooms(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error(err);
      showFeedback('error', err.message || 'Failed to load rooms');
    } finally {
      setLoadingRooms(false);
    }
  };

  const fetchAllReports = async () => {
    setLoadingReports(true);
    try {
      const res = await fetch(`${API_URL}/api/admin/reports`, { headers: { Authorization: `Bearer ${token}` } });
      const text = await res.text();
      const data = text ? JSON.parse(text) : [];
      if (!res.ok) throw new Error(data.error || 'Failed to fetch reports');
      setReports(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error(err);
      showFeedback('error', err.message || 'Failed to load reports');
    } finally {
      setLoadingReports(false);
    }
  };

  const refreshAll = async () => {
    await Promise.all([fetchAllRooms(), fetchAllReports()]);
  };

  const runRoomAction = async (roomId, action) => {
    const key = `room-${roomId}-${action}`;
    setBusyKey(key);
    try {
      const res = await fetch(`${API_URL}/api/admin/rooms/${roomId}/${action}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` }
      });
      const text = await res.text();
      const data = text ? JSON.parse(text) : {};
      if (!res.ok) throw new Error(data.error || `Failed to ${action} room`);
      showFeedback('success', data.message || `Room ${action} successful`);
      setConfirmAction(null);
      await fetchAllRooms();
    } catch (err) {
      showFeedback('error', err.message || `Failed to ${action} room`);
    } finally {
      setBusyKey('');
    }
  };

  const runRoomDelete = async (roomId) => {
    const key = `room-${roomId}-delete`;
    setBusyKey(key);
    try {
      const res = await fetch(`${API_URL}/api/rooms/${roomId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      const text = await res.text();
      const data = text ? JSON.parse(text) : {};
      if (!res.ok) {
        if (res.status === 404) {
          setConfirmAction(null);
          await refreshAll();
        }
        throw new Error(data.error || 'Failed to delete listing');
      }
      showFeedback('success', data.message || 'Listing removed successfully');
      setConfirmAction(null);
      await refreshAll();
    } catch (err) {
      showFeedback('error', err.message || 'Failed to delete listing');
    } finally {
      setBusyKey('');
    }
  };

  const runReportAction = async (reportId, action) => {
    const key = `report-${reportId}-${action}`;
    setBusyKey(key);
    try {
      const note = (reportNotes[reportId] || '').trim();
      const res = await fetch(`${API_URL}/api/admin/reports/${reportId}/${action}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify(note ? { note } : {})
      });
      const text = await res.text();
      const data = text ? JSON.parse(text) : {};
      if (!res.ok) throw new Error(data.error || `Failed to ${action} report`);
      showFeedback('success', data.message || `Report ${action} successful`);
      setConfirmAction(null);
      setReportNotes((prev) => ({ ...prev, [reportId]: '' }));
      await refreshAll(); // keep room/report counts in sync (under-review affects room)
    } catch (err) {
      showFeedback('error', err.message || `Failed to ${action} report`);
    } finally {
      setBusyKey('');
    }
  };

  const pendingRooms = rooms.filter((r) => r.verification_status === 'Pending');
  const verifiedRooms = rooms.filter((r) => r.verification_status === 'Verified');
  const underReviewRooms = rooms.filter((r) => r.verification_status === 'Under Review');
  const rejectedRooms = rooms.filter((r) => r.verification_status === 'Rejected');

  const tabs = [
    { id: 'pending', label: 'Pending Listings', count: pendingRooms.length, icon: Clock },
    { id: 'verified', label: 'Verified Listings', count: verifiedRooms.length, icon: CheckCircle2 },
    { id: 'under-review', label: 'Under Review', count: underReviewRooms.length, icon: AlertTriangle },
    { id: 'rejected', label: 'Rejected Listings', count: rejectedRooms.length, icon: X },
    { id: 'reports', label: 'Reported Listings', count: reports.length, icon: List }
  ];

  const activeRooms =
    activeTab === 'pending' ? pendingRooms :
    activeTab === 'verified' ? verifiedRooms :
    activeTab === 'under-review' ? underReviewRooms :
    activeTab === 'rejected' ? rejectedRooms : [];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="bg-gradient-to-r from-gray-900 to-red-900 rounded-3xl p-6 md:p-8 text-white shadow-lg mb-6">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center space-x-2 bg-white/10 backdrop-blur-md px-3 py-1 rounded-full text-xs font-semibold w-fit mb-3">
              <Shield className="w-3.5 h-3.5 text-red-300" />
              <span>Admin Moderation Portal</span>
            </div>
            <h2 className="text-2xl md:text-3xl font-black">Admin: {user.name}</h2>
            <p className="text-gray-300 text-sm mt-1">Review listings, verify property details, and moderate reports.</p>
          </div>
          <div className="flex items-center gap-3">
            <div className="bg-white/10 px-4 py-2 rounded-2xl text-xs font-bold">
              Total Listings: {rooms.length}
            </div>
            <button
              onClick={refreshAll}
              disabled={loadingRooms || loadingReports || !!busyKey}
              className="bg-white/10 hover:bg-white/20 disabled:opacity-60 px-3 py-2 rounded-2xl text-xs font-bold flex items-center gap-2"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${(loadingRooms || loadingReports) ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>
      </div>

      {feedback && (
        <div className={`mb-5 rounded-2xl px-4 py-3 text-sm font-medium border ${feedback.type === 'success' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-red-50 text-red-800 border-red-200'}`}>
          <div className="flex items-start justify-between gap-3">
            <span>{feedback.message}</span>
            <button onClick={() => setFeedback(null)} className="text-current/70 hover:text-current" aria-label="Dismiss message">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <div className="mb-6 flex flex-wrap gap-2">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => { setActiveTab(tab.id); setConfirmAction(null); }}
              className={`px-3 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 border ${active ? 'bg-red-700 text-white border-red-700 shadow-sm' : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'}`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
              <span className={`px-1.5 py-0.5 rounded-full text-[10px] ${active ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-700'}`}>{tab.count}</span>
            </button>
          );
        })}
      </div>
      {activeTab !== 'reports' ? (
        <RoomsSection
          rooms={activeRooms}
          loading={loadingRooms}
          activeTab={activeTab}
          busyKey={busyKey}
          confirmAction={confirmAction}
          setConfirmAction={setConfirmAction}
          runRoomAction={runRoomAction}
          runRoomDelete={runRoomDelete}
        />
      ) : (
        <ReportsSection
          reports={reports}
          loading={loadingReports}
          busyKey={busyKey}
          confirmAction={confirmAction}
          setConfirmAction={setConfirmAction}
          runReportAction={runReportAction}
          reportNotes={reportNotes}
          setReportNotes={setReportNotes}
        />
      )}
    </div>
  );
}

function RoomsSection({ rooms, loading, activeTab, busyKey, confirmAction, setConfirmAction, runRoomAction, runRoomDelete }) {
  const sectionTitles = {
    pending: 'Pending Listings',
    verified: 'Verified Listings',
    'under-review': 'Listings Under Review',
    rejected: 'Rejected Listings'
  };

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h3 className="text-xl font-bold text-gray-900">{sectionTitles[activeTab]}</h3>
        <p className="text-xs text-gray-500">{rooms.length} item{rooms.length === 1 ? '' : 's'}</p>
      </div>

      {loading ? (
        <div className="text-center py-16 bg-white rounded-3xl border border-gray-100 text-gray-500 font-medium">
          <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-3 text-red-600" />
          Loading listings...
        </div>
      ) : rooms.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-3xl border border-dashed border-gray-200">
          <Home className="w-12 h-12 text-gray-300 mx-auto mb-3" />
          <h4 className="text-base font-bold text-gray-800">No listings in this section</h4>
          <p className="text-sm text-gray-500 mt-1">Listings matching this status will appear here.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          {rooms.map((room) => (
            <RoomModerationCard
              key={room.id}
              room={room}
              busyKey={busyKey}
              confirmAction={confirmAction}
              setConfirmAction={setConfirmAction}
              runRoomAction={runRoomAction}
              runRoomDelete={runRoomDelete}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function RoomModerationCard({ room, busyKey, confirmAction, setConfirmAction, runRoomAction, runRoomDelete }) {
  const [activePhoto, setActivePhoto] = useState(0);
  const photos = Array.isArray(room.photos) && room.photos.length > 0
    ? room.photos
    : ['https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=800&q=80'];
  const safeActivePhoto = Math.min(activePhoto, photos.length - 1);
  const coordsOk = hasValidCoords(room.latitude, room.longitude);
  const isConfirming = confirmAction?.type === 'room' && confirmAction?.id === room.id;
  const verification = VERIFICATION_STYLES[room.verification_status] || VERIFICATION_STYLES.Pending;
  const availabilityClass = AVAILABILITY_STYLES[room.availability_status] || AVAILABILITY_STYLES.Available;

  const actionButtons = [];
  if (room.verification_status !== 'Verified') {
    actionButtons.push({ action: 'approve', label: 'Approve', className: 'bg-emerald-600 hover:bg-emerald-700 text-white' });
  }
  if (room.verification_status !== 'Under Review') {
    actionButtons.push({ action: 'under-review', label: 'Mark Under Review', className: 'bg-blue-600 hover:bg-blue-700 text-white' });
  }
  if (room.verification_status !== 'Rejected') {
    actionButtons.push({ action: 'reject', label: 'Reject', className: 'bg-red-600 hover:bg-red-700 text-white' });
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
      <div className="bg-gray-100">
        <div className="relative h-56">
          <img src={photos[safeActivePhoto]} alt={room.title} className="w-full h-full object-cover" />
          <div className="absolute top-3 left-3 flex flex-wrap gap-2">
            <StatusBadge className={verification.color}>{verification.label}</StatusBadge>
            <StatusBadge className={availabilityClass}>{room.availability_status || 'Available'}</StatusBadge>
          </div>
          <div className="absolute top-3 right-3 bg-black/60 text-white px-2.5 py-1 rounded-full text-[10px] font-semibold">
            Room #{room.id}
          </div>
        </div>
        {photos.length > 1 && (
          <div className="flex gap-2 p-2 overflow-x-auto bg-white border-b border-gray-100">
            {photos.map((p, idx) => (
              <button
                key={`${room.id}-photo-${idx}`}
                onClick={() => setActivePhoto(idx)}
                className={`w-14 h-14 rounded-lg overflow-hidden border-2 flex-shrink-0 ${idx === safeActivePhoto ? 'border-red-600' : 'border-transparent opacity-70 hover:opacity-100'}`}
                aria-label={`Show photo ${idx + 1}`}
              >
                <img src={p} alt="" className="w-full h-full object-cover" />
              </button>
            ))}
            <div className="ml-auto flex items-center text-[10px] text-gray-500 pr-1">
              <ImageIcon className="w-3 h-3 mr-1" /> {photos.length} photo{photos.length === 1 ? '' : 's'}
            </div>
          </div>
        )}
      </div>

      <div className="p-5 space-y-4">
        <div>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h4 className="font-bold text-gray-900 text-lg leading-tight">{room.title}</h4>
              <div className="flex items-center gap-1 text-xs text-red-600 font-semibold mt-1">
                <MapPin className="w-3.5 h-3.5" />
                <span>{room.tole_area}, Dhangadhi</span>
              </div>
            </div>
            <div className="text-right">
              <div className="text-lg font-black text-gray-900">NPR {Number(room.rent || 0).toLocaleString()}</div>
              <div className="text-[11px] text-gray-500">per month</div>
            </div>
          </div>
          <p className="text-sm text-gray-600 mt-3 whitespace-pre-line">{room.description || 'No description provided.'}</p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
          <InfoItem label="Room Type" value={room.room_type || 'N/A'} />
          <InfoItem label="Tenant Preference" value={room.tenant_preference || 'Any'} />
          <InfoItem label="Water" value={room.water_type || 'N/A'} icon={Droplets} />
          <InfoItem label="Electricity" value={room.electricity_rate != null ? `NPR ${room.electricity_rate}/unit` : 'N/A'} icon={Zap} />
          <InfoItem label="Last Confirmed" value={formatDate(room.last_confirmed_at)} icon={Calendar} />
          <InfoItem label="Availability" value={room.availability_status || 'Available'} />
        </div>

        <div>
          <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">Amenities</p>
          {Array.isArray(room.amenities) && room.amenities.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {room.amenities.map((a, i) => (
                <span key={`${room.id}-amenity-${i}`} className="bg-gray-100 text-gray-700 px-2 py-1 rounded-md text-[10px] font-medium border border-gray-200">{a}</span>
              ))}
            </div>
          ) : (
            <p className="text-xs text-gray-500">No amenities listed.</p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="bg-gray-50 rounded-xl border border-gray-100 p-3">
            <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-2">Landlord</p>
            <div className="space-y-1 text-xs text-gray-700">
              <div className="flex items-center gap-2"><User className="w-3.5 h-3.5 text-gray-400" /><span className="font-medium">{room.gharbeti_name || 'N/A'}</span></div>
              <div className="flex items-center gap-2"><Phone className="w-3.5 h-3.5 text-gray-400" /><span>{room.gharbeti_phone || 'N/A'}</span></div>
            </div>
          </div>
          <div className="bg-gray-50 rounded-xl border border-gray-100 p-3">
            <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-2">Property Location</p>
            {coordsOk ? (
              <div className="h-28 rounded-lg overflow-hidden border border-gray-200">
                <MapContainer center={[Number(room.latitude), Number(room.longitude)]} zoom={15} style={{ height: '100%', width: '100%' }} scrollWheelZoom={false}>
                  <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
                  <Marker position={[Number(room.latitude), Number(room.longitude)]} />
                </MapContainer>
              </div>
            ) : (
              <div className="h-28 rounded-lg border border-dashed border-gray-300 bg-white flex items-center justify-center text-center px-3">
                <p className="text-xs text-gray-500">Location unavailable (no valid coordinates saved).</p>
              </div>
            )}
          </div>
        </div>

        {isConfirming ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
            <p className="text-sm font-semibold text-amber-900">Confirm action</p>
            <p className="text-xs text-amber-800 mt-1">
              {confirmAction.action === 'reject' && 'Reject this listing? It will be marked as Rejected and hidden from public discovery.'}
              {confirmAction.action === 'approve' && 'Approve this listing? It will be marked Verified and available for public discovery (subject to freshness/availability rules).'}
              {confirmAction.action === 'under-review' && 'Move this listing to Under Review? It will be hidden from public discovery until reviewed.'}
              {confirmAction.action === 'delete' && 'Remove this listing permanently? This deletes the room and its inquiries and cannot be undone.'}
            </p>
            <div className="mt-3 flex items-center gap-2">
              <button
                onClick={() => confirmAction.action === 'delete' ? runRoomDelete(room.id) : runRoomAction(room.id, confirmAction.action)}
                disabled={busyKey === `room-${room.id}-${confirmAction.action}`}
                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-gray-900 text-white hover:bg-black disabled:opacity-60"
              >
                {busyKey === `room-${room.id}-${confirmAction.action}` ? 'Processing...' : 'Confirm'}
              </button>
              <button
                onClick={() => setConfirmAction(null)}
                disabled={!!busyKey}
                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-60"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2 pt-1">
            {actionButtons.map((btn) => {
              const key = `room-${room.id}-${btn.action}`;
              const isBusy = busyKey === key;
              const needsConfirm = btn.action === 'reject' || btn.action === 'under-review';
              return (
                <button
                  key={btn.action}
                  onClick={() => needsConfirm ? setConfirmAction({ type: 'room', id: room.id, action: btn.action }) : runRoomAction(room.id, btn.action)}
                  disabled={!!busyKey}
                  className={`px-3 py-2 rounded-xl text-xs font-bold transition-all disabled:opacity-60 ${btn.className}`}
                >
                  {isBusy ? 'Processing...' : btn.label}
                </button>
              );
            })}
            <button
              onClick={() => setConfirmAction({ type: 'room', id: room.id, action: 'delete' })}
              disabled={!!busyKey}
              className="px-3 py-2 rounded-xl text-xs font-bold transition-all disabled:opacity-60 bg-gray-700 hover:bg-gray-800 text-white flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{busyKey === `room-${room.id}-delete` ? 'Processing...' : 'Remove Listing'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function InfoItem({ label, value, icon: Icon }) {
  return (
    <div className="bg-gray-50 rounded-lg border border-gray-100 p-2.5">
      <p className="text-[10px] text-gray-500 font-semibold uppercase tracking-wide flex items-center gap-1">
        {Icon ? <Icon className="w-3 h-3" /> : null}
        <span>{label}</span>
      </p>
      <p className="text-xs font-medium text-gray-800 mt-1 break-words">{value}</p>
    </div>
  );
}
function ReportsSection({ reports, loading, busyKey, confirmAction, setConfirmAction, runReportAction, reportNotes, setReportNotes }) {
  const actionMeta = {
    review: { label: 'Review', className: 'bg-blue-600 hover:bg-blue-700 text-white', confirm: false },
    'under-review': { label: 'Mark Listing Under Review', className: 'bg-amber-600 hover:bg-amber-700 text-white', confirm: true },
    dismiss: { label: 'Dismiss', className: 'bg-gray-700 hover:bg-gray-800 text-white', confirm: true },
    resolve: { label: 'Resolve', className: 'bg-emerald-600 hover:bg-emerald-700 text-white', confirm: true }
  };

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h3 className="text-xl font-bold text-gray-900">Reported Listings</h3>
          <p className="text-xs text-gray-500 mt-1">Review reports and take moderation action. Reporter identities are not shown.</p>
        </div>
        <p className="text-xs text-gray-500">{reports.length} report{reports.length === 1 ? '' : 's'}</p>
      </div>

      {loading ? (
        <div className="text-center py-16 bg-white rounded-3xl border border-gray-100 text-gray-500 font-medium">
          <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-3 text-red-600" />
          Loading reports...
        </div>
      ) : reports.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-3xl border border-dashed border-gray-200">
          <CheckCircle2 className="w-12 h-12 text-gray-300 mx-auto mb-3" />
          <h4 className="text-base font-bold text-gray-800">No reports to moderate</h4>
          <p className="text-sm text-gray-500 mt-1">New listing reports will appear here.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {reports.map((report) => {
            const statusClass = REPORT_STATUS_STYLES[report.status] || 'bg-gray-100 text-gray-700 border-gray-200';
            const noteValue = reportNotes[report.id] ?? '';
            const isConfirming = confirmAction?.type === 'report' && confirmAction?.id === report.id;
            const confirmingMeta = isConfirming ? actionMeta[confirmAction.action] : null;
            const roomMissing = report.room_exists === false || (report.room_exists === undefined && !report.room_title && !report.tole_area);
            return (
              <div key={report.id} className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5">
                <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                  <div className="space-y-2 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-mono text-gray-500">Report #{report.id}</span>
                      <StatusBadge className={statusClass}>{report.status || 'pending'}</StatusBadge>
                      {roomMissing && <StatusBadge className="bg-gray-100 text-gray-700 border-gray-200">Room Deleted</StatusBadge>}
                    </div>
                    <div>
                      <h4 className="font-bold text-gray-900">{roomMissing ? 'Deleted room listing' : (report.room_title || `Room #${report.room_id}`)}</h4>
                      <p className="text-xs text-gray-500 mt-0.5">
                        {roomMissing
                          ? `The associated room record was deleted (Room ID: ${report.room_id ?? 'N/A'}).`
                          : `${report.tole_area ? `${report.tole_area}, Dhangadhi` : 'Location unavailable'} · Room ID: ${report.room_id}`}
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <div className="bg-gray-50 border border-gray-100 rounded-lg p-2.5">
                        <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wide">Reason</p>
                        <p className="text-gray-800 mt-1">{report.reason}</p>
                      </div>
                      <div className="bg-gray-50 border border-gray-100 rounded-lg p-2.5">
                        <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wide">Reported At</p>
                        <p className="text-gray-800 mt-1">{formatDate(report.created_at)}</p>
                      </div>
                    </div>
                    <div className="text-xs text-gray-600">
                      <span className="font-semibold text-gray-700">Resolution note: </span>
                      <span>{report.resolution_note ? report.resolution_note : 'None'}</span>
                      {report.resolved_at ? <span className="text-gray-500"> · Resolved at {formatDate(report.resolved_at)}</span> : null}
                    </div>
                  </div>

                  <div className="w-full lg:w-[360px] flex-shrink-0">
                    <label className="block text-[10px] font-bold text-gray-600 mb-1 uppercase tracking-wider">Moderation note (optional)</label>
                    <textarea
                      value={noteValue}
                      onChange={(e) => setReportNotes((prev) => ({ ...prev, [report.id]: e.target.value }))}
                      rows={2}
                      placeholder="Add a note for this action..."
                      className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-red-500 resize-y"
                      disabled={!!busyKey}
                    />
                    {isConfirming ? (
                      <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
                        <p className="text-xs font-semibold text-amber-900">Confirm: {confirmingMeta?.label}</p>
                        <p className="text-[11px] text-amber-800 mt-1">
                          {confirmAction.action === 'dismiss' && 'Dismiss this report as invalid? The report will be marked dismissed.'}
                          {confirmAction.action === 'resolve' && 'Resolve this report? Mark it resolved after investigation.'}
                          {confirmAction.action === 'under-review' && 'Mark the reported listing Under Review? This also updates the room verification status.'}
                        </p>
                        <div className="mt-2 flex items-center gap-2">
                          <button
                            onClick={() => runReportAction(report.id, confirmAction.action)}
                            disabled={busyKey === `report-${report.id}-${confirmAction.action}`}
                            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-gray-900 text-white hover:bg-black disabled:opacity-60"
                          >
                            {busyKey === `report-${report.id}-${confirmAction.action}` ? 'Processing...' : 'Confirm'}
                          </button>
                          <button
                            onClick={() => setConfirmAction(null)}
                            disabled={!!busyKey}
                            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-60"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {Object.entries(actionMeta).map(([action, meta]) => {
                          const key = `report-${report.id}-${action}`;
                          const isBusy = busyKey === key;
                          const roomActionUnavailable = action === 'under-review' && roomMissing;
                          // Review is only meaningful for pending; keep others available for admin workflow.
                          const disabled = !!busyKey || (action === 'review' && report.status !== 'pending') || roomActionUnavailable;
                          return (
                            <button
                              key={action}
                              onClick={() => meta.confirm ? setConfirmAction({ type: 'report', id: report.id, action }) : runReportAction(report.id, action)}
                              disabled={disabled}
                              title={roomActionUnavailable ? 'Associated room was deleted' : undefined}
                              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all disabled:opacity-50 ${meta.className}`}
                            >
                              {isBusy ? 'Processing...' : meta.label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
