import React from 'react';
import { MapPin, Home, CheckCircle, Clock } from 'lucide-react';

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

export default function RoomCard({ room, onSelectRoom }) {
  const photo = room.photos && room.photos.length > 0 ? room.photos[0] : 'https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=800&q=80';
  const verification = VERIFICATION_STYLES[room.verification_status] || VERIFICATION_STYLES.Pending;
  const availabilityColor = AVAILABILITY_STYLES[room.availability_status] || AVAILABILITY_STYLES.Available;

  return (
    <div className="bg-white rounded-2xl shadow-sm hover:shadow-lg transition-all duration-300 border border-gray-100 overflow-hidden flex flex-col group">
      <div className="relative h-48 overflow-hidden bg-gray-100">
        <img
          src={photo}
          alt={room.title}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
        />
        <div className="absolute top-3 left-3">
          <span className={`px-3 py-1 rounded-full text-xs font-bold shadow-sm ${verification.color}`}>
            {verification.label}
          </span>
        </div>
        <div className="absolute top-3 right-3 bg-black/60 backdrop-blur-md text-white px-3 py-1 rounded-full text-xs font-semibold">
          {room.room_type || 'Single Room'}
        </div>
        <div className="absolute bottom-3 left-3">
          <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold shadow-sm ${availabilityColor}`}>
            {room.availability_status || 'Available'}
          </span>
        </div>
      </div>

      <div className="p-5 flex-1 flex flex-col justify-between">
        <div>
          <div className="flex items-center space-x-1.5 text-xs text-red-600 font-bold mb-1">
            <MapPin className="w-3.5 h-3.5" />
            <span>{room.tole_area}, Dhangadhi</span>
          </div>

          <h3 className="font-bold text-gray-900 text-base mb-2 line-clamp-1 group-hover:text-red-600 transition-colors">
            {room.title}
          </h3>

          <p className="text-gray-600 text-xs mb-4 line-clamp-2">
            {room.description || 'No description provided.'}
          </p>

          {room.amenities && room.amenities.length > 0 && (
            <div className="flex flex-wrap gap-1 mb-4">
              {room.amenities.slice(0, 3).map((amenity, idx) => (
                <span key={idx} className="bg-gray-100 text-gray-600 px-2 py-0.5 rounded-md text-[10px] font-medium">
                  {amenity}
                </span>
              ))}
              {room.amenities.length > 3 && (
                <span className="text-[10px] text-gray-400 self-center">+{room.amenities.length - 3} more</span>
              )}
            </div>
          )}
        </div>

        <div className="pt-4 border-t border-gray-100 flex items-center justify-between mt-auto">
          <div>
            <span className="text-[10px] text-gray-400 block font-medium">Monthly Rent</span>
            <span className="text-lg font-black text-gray-900">
              NPR {room.rent.toLocaleString()} <span className="text-xs font-normal text-gray-500">/mo</span>
            </span>
          </div>

          <button
            onClick={() => onSelectRoom(room)}
            className="bg-red-50 hover:bg-red-600 text-red-600 hover:text-white font-semibold px-4 py-2 rounded-xl text-xs transition-all shadow-sm"
          >
            View Details
          </button>
        </div>
      </div>
    </div>
  );
}
