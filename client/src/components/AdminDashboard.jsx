import React, { useState, useEffect } from 'react';
import { API_URL } from '../config';
import { Shield, Trash2, MapPin, Home, AlertTriangle } from 'lucide-react';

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

export default function AdminDashboard({ user, token }) {
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetchAllRooms();
  }, []);

  const fetchAllRooms = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/api/admin/rooms`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const text = await res.text();
      const data = text ? JSON.parse(text) : [];
      if (!res.ok) throw new Error(data.error || 'Failed to fetch rooms');
      setRooms(data);
    } catch (err) {
      console.error(err);
      alert(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleAdminAction = async (id, action) => {
    try {
      const res = await fetch(`${API_URL}/api/admin/rooms/${id}/${action}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` }
      });
      const text = await res.text();
      const data = text ? JSON.parse(text) : {};
      if (!res.ok) throw new Error(data.error || `Failed to ${action}`);
      fetchAllRooms();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleDeleteRoom = async (id) => {
    if (!confirm('ADMIN ACTION: Are you sure you want to delete this listing as fake or rented?')) return;
    try {
      const res = await fetch(`${API_URL}/api/rooms/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      const text = await res.text();
      const data = text ? JSON.parse(text) : {};
      if (!res.ok) throw new Error(data.error || 'Failed to delete room');
      fetchAllRooms();
    } catch (err) {
      alert(err.message);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="bg-gradient-to-r from-gray-900 to-red-900 rounded-3xl p-6 md:p-8 text-white shadow-lg mb-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2 bg-white/10 backdrop-blur-md px-3 py-1 rounded-full text-xs font-semibold w-fit mb-3">
            <Shield className="w-3.5 h-3.5 text-red-300" />
            <span>Admin Moderation Portal</span>
          </div>
          <h2 className="text-2xl md:text-3xl font-black">Admin: {user.name}</h2>
          <p className="text-gray-300 text-sm mt-1">Review all Dhangadhi room listings, moderate fake posts, and remove rented properties.</p>
        </div>
        <div className="bg-white/10 px-4 py-2 rounded-2xl text-xs font-bold">
          Total System Listings: {rooms.length}
        </div>
      </div>

      <div className="mb-6 flex items-center justify-between">
        <h3 className="text-xl font-bold text-gray-900">All Room & Flat Listings (Moderation View)</h3>
      </div>

      {loading ? (
        <div className="text-center py-20 text-gray-400 font-medium">Loading all rooms...</div>
      ) : rooms.length === 0 ? (
        <div className="text-center py-20 bg-white rounded-3xl border border-dashed border-gray-200">
          <Home className="w-12 h-12 text-gray-300 mx-auto mb-3" />
          <h3 className="text-base font-bold text-gray-800">No rooms in the system</h3>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {rooms.map(room => (
            <div key={room.id} className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden flex flex-col justify-between">
              <div>
                <div className="relative h-44 bg-gray-100">
                  <img
                    src={room.photos && room.photos.length > 0 ? room.photos[0] : 'https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=800&q=80'}
                    alt={room.title}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute top-3 left-3 flex flex-col gap-1">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${VERIFICATION_STYLES[room.verification_status]?.color || 'bg-gray-400 text-white'}`}>
                      {VERIFICATION_STYLES[room.verification_status]?.label || 'Pending Verification'}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${AVAILABILITY_STYLES[room.availability_status] || AVAILABILITY_STYLES.Available}`}>
                      {room.availability_status || 'Available'}
                    </span>
                  </div>
                  <div className="absolute top-3 right-3 bg-black/60 backdrop-blur-md text-white px-2.5 py-0.5 rounded-full text-[10px] font-semibold">
                    Owner ID: {room.gharbeti_id} ({room.gharbeti_name})
                  </div>
                </div>

                <div className="p-5">
                  <div className="flex items-center space-x-1 text-xs text-red-600 font-bold mb-1">
                    <MapPin className="w-3.5 h-3.5" />
                    <span>{room.tole_area}, Dhangadhi</span>
                  </div>
                  <h4 className="font-bold text-gray-900 text-base mb-1 line-clamp-1">{room.title}</h4>
                  <p className="text-gray-500 text-xs mb-3 line-clamp-2">{room.description}</p>
                  
                  <div className="space-y-1 text-xs text-gray-600 bg-gray-50 p-3 rounded-xl border border-gray-100 mb-3">
                    <div><strong>Preference:</strong> {room.tenant_preference || 'Any'}</div>
                    <div><strong>Water:</strong> {room.water_type || '24hr Boring'}</div>
                    <div><strong>Electricity:</strong> NPR {room.electricity_rate || 13}/unit</div>
                    <div><strong>Last Confirmed:</strong> {room.last_confirmed_at ? new Date(room.last_confirmed_at).toLocaleDateString() : 'N/A'}</div>
                    <div><strong>Verification:</strong> {VERIFICATION_STYLES[room.verification_status]?.label || 'Pending Verification'}</div>
                    <div><strong>Availability:</strong> {room.availability_status || 'Available'}</div>
                  </div>

                  <div className="text-lg font-black text-gray-900">
                    NPR {room.rent.toLocaleString()} <span className="text-xs font-normal text-gray-500">/mo</span>
                  </div>
                </div>
              </div>

              <div className="px-5 py-3 bg-gray-50 border-t border-gray-100 flex items-center justify-between">
                <span className="text-[10px] text-gray-500 font-medium">Landlord: {room.gharbeti_name} ({room.gharbeti_phone})</span>
                <div className="flex items-center space-x-2">
                  {room.verification_status === 'Pending' || room.verification_status === 'Under Review' || room.verification_status === 'Rejected' ? (
                    <button
                      onClick={() => handleAdminAction(room.id, 'approve')}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-sm flex items-center space-x-1"
                    >
                      <Shield className="w-3 h-3" />
                      <span>Approve</span>
                    </button>
                  ) : (
                    <button
                      onClick={() => handleAdminAction(room.id, 'under-review')}
                      className="bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-sm flex items-center space-x-1"
                    >
                      <AlertTriangle className="w-3 h-3" />
                      <span>Under Review</span>
                    </button>
                  )}
                  {room.verification_status === 'Verified' ? (
                    <button
                      onClick={() => handleAdminAction(room.id, 'reject')}
                      className="bg-red-600 hover:bg-red-700 text-white px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-sm flex items-center space-x-1"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Reject</span>
                    </button>
                  ) : null}
                  <button
                    onClick={() => handleDeleteRoom(room.id)}
                    className="bg-gray-600 hover:bg-gray-700 text-white px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-sm flex items-center space-x-1"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Remove</span>
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
