import React, { useState, useEffect } from 'react';
import { API_URL } from '../config';
import { MessageSquare, MapPin, Phone, Home, ExternalLink } from 'lucide-react';

export default function TenantDashboard({ user, token }) {
  const [inquiries, setInquiries] = useState([]);

  useEffect(() => {
    fetchInquiries();
  }, []);

  const fetchInquiries = async () => {
    try {
      const res = await fetch(`${API_URL}/api/inquiries`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const text = await res.text();
      const data = text ? JSON.parse(text) : [];
      setInquiries(data);
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="bg-gradient-to-r from-blue-600 to-indigo-700 rounded-3xl p-6 md:p-8 text-white shadow-lg mb-8">
        <h2 className="text-2xl md:text-3xl font-black">My Inquiries & Messages</h2>
        <p className="text-blue-100 text-sm mt-1">Track messages you've sent to Gharbetis across Dhangadhi for various rooms and flats.</p>
      </div>

      {inquiries.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-3xl border border-dashed border-gray-200">
          <MessageSquare className="w-12 h-12 text-gray-300 mx-auto mb-3" />
          <h3 className="text-base font-bold text-gray-800">No inquiries sent yet</h3>
          <p className="text-xs text-gray-500 mt-1">Browse rooms and click "View Details" to send an inquiry message to Gharbetis.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {inquiries.map(inq => (
            <div key={inq.id} className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center space-x-2">
                  <span className="bg-blue-50 text-blue-700 px-2.5 py-0.5 rounded-md text-xs font-bold">
                    {inq.room_title}
                  </span>
                  <span className="text-xs text-gray-400">({inq.tole_area}, NPR {inq.rent}/mo)</span>
                </div>
                <p className="text-sm font-medium text-gray-800 bg-gray-50 p-3 rounded-xl border border-gray-100 mt-2">
                  "{inq.message}"
                </p>
                <p className="text-[11px] text-gray-400 pt-1">
                  Sent to Gharbeti: <strong className="text-gray-700">{inq.recipient_name}</strong> | Phone: <strong className="text-gray-700">{inq.sender_phone || inq.phone || 'N/A'}</strong>
                </p>
              </div>
              <div className="flex items-center space-x-2">
                <a
                  href={`tel:${inq.sender_phone || inq.phone}`}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-4 py-2 rounded-xl text-xs transition-all shadow-sm flex items-center space-x-1"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>Call Landlord</span>
                </a>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
