import React, { useState, useEffect } from 'react';
import Navbar from './components/Navbar';
import AuthModal from './components/AuthModal';
import RoomCard from './components/RoomCard';
import RoomDetailModal from './components/RoomDetailModal';
import GharbetiDashboard from './components/GharbetiDashboard';
import TenantDashboard from './components/TenantDashboard';
import AdminDashboard from './components/AdminDashboard';
import { API_URL } from './config';
import { Search, MapPin, SlidersHorizontal, Home, Building2, Shield, Sparkles } from 'lucide-react';
import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet';
import L from 'leaflet';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';
import { matchesRoomSearch } from './searchRooms';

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

export default function App() {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(localStorage.getItem('dhangadhi_token') || '');
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('home'); // 'home', 'gharbeti', 'tenant'

  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(false);
  const [roomsError, setRoomsError] = useState('');
  const [selectedRoom, setSelectedRoom] = useState(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTole, setSelectedTole] = useState('');
  const [selectedRoomType, setSelectedRoomType] = useState('');
  const [minRent, setMinRent] = useState('');
  const [maxRent, setMaxRent] = useState('');
  const [viewMode, setViewMode] = useState('list'); // 'list' or 'map'

  const toleOptions = [
    'Campus Road',
    'Traffic Chowk',
    'Hasanpur',
    'Parkmod',
    'Malika',
    'Boradaha',
    'Santoshi Tole',
    'Bhasakund',
    'Shivaji Chowk'
  ];

  useEffect(() => {
    if (token) {
      fetchUser();
    }
  }, [token]);

  useEffect(() => {
    fetchRooms();
  }, [selectedTole, selectedRoomType, minRent, maxRent]);

  const fetchUser = async () => {
    try {
      const res = await fetch(`${API_URL}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const text = await res.text();
        const data = text ? JSON.parse(text) : null;
        setUser(data);
      } else {
        localStorage.removeItem('dhangadhi_token');
        setToken('');
        setUser(null);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const fetchRooms = async () => {
    setLoading(true);
    setRoomsError('');
    try {
      const params = new URLSearchParams();
      if (minRent) params.set('minRent', minRent);
      if (maxRent) params.set('maxRent', maxRent);
      if (selectedTole) params.set('tole_area', selectedTole);
      if (selectedRoomType) params.set('room_type', selectedRoomType);
      const qs = params.toString();
      const url = `/api/rooms${qs ? `?${qs}` : ''}`;

      const res = await fetch(`${API_URL}${url}`);
      const text = await res.text();
      if (!text.trim()) {
        throw new Error('Received an invalid response from the server.');
      }
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error('Received an invalid response from the server.');
      }
      if (!res.ok) {
        throw new Error((data && data.error) || 'Failed to load rooms.');
      }
      if (!Array.isArray(data)) {
        throw new Error('Received an unexpected response from the server.');
      }
      setRooms(data);
    } catch (err) {
      console.error(err);
      setRooms([]);
      const msg = err && err.message ? err.message : 'Failed to load rooms.';
      if (msg.includes('Failed to fetch') || msg.includes('NetworkError') || msg.toLowerCase().includes('network')) {
        setRoomsError('Could not connect to the server. Please check your connection and try again.');
      } else {
        setRoomsError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (email, password) => {
    const res = await fetch(`${API_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : {};
    if (!res.ok) throw new Error(data.error || 'Login failed');
    
    localStorage.setItem('dhangadhi_token', data.token);
    setToken(data.token);
    setUser(data.user);
    if (data.user.role === 'gharbeti') {
      setActiveTab('gharbeti');
    } else if (data.user.role === 'admin') {
      setActiveTab('admin');
    } else {
      setActiveTab('home');
    }
  };

  const handleRegister = async ({ name, email, password, role, phone }) => {
    const res = await fetch(`${API_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password, role, phone })
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : {};
    if (!res.ok) throw new Error(data.error || 'Registration failed');
    
    localStorage.setItem('dhangadhi_token', data.token);
    setToken(data.token);
    setUser(data.user);
    if (data.user.role === 'gharbeti') {
      setActiveTab('gharbeti');
    } else if (data.user.role === 'admin') {
      setActiveTab('admin');
    } else {
      setActiveTab('home');
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('dhangadhi_token');
    setToken('');
    setUser(null);
    setActiveTab('home');
  };

  const handleSendInquiry = async ({ roomId, message, phone }) => {
    const res = await fetch(`${API_URL}/api/inquiries`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ roomId, message, phone })
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : {};
    if (!res.ok) throw new Error(data.error || 'Failed to send inquiry');
    return data;
  };

  // Filter rooms by search query on title, tole/area, description, and amenities
  const filteredRooms = rooms.filter((room) => matchesRoomSearch(room, searchQuery));

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col font-sans">
      <Navbar
        user={user}
        onOpenAuth={() => setIsAuthOpen(true)}
        onLogout={handleLogout}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
      />

      <main className="flex-1">
        {activeTab === 'gharbeti' && user?.role === 'gharbeti' ? (
          <GharbetiDashboard user={user} token={token} />
        ) : activeTab === 'admin' && user?.role === 'admin' ? (
          <AdminDashboard user={user} token={token} />
        ) : activeTab === 'tenant' && user?.role === 'bhada_basne' ? (
          <TenantDashboard user={user} token={token} />
        ) : (
          <div>
            {/* Hero Section */}
            <div className="bg-gradient-to-br from-red-600 via-red-700 to-red-900 text-white py-16 px-4 sm:px-6 lg:px-8 relative overflow-hidden">
              <div className="absolute inset-0 opacity-10 bg-[radial-gradient(#fff_1px,transparent_1px)] [background-size:16px_16px]"></div>
              <div className="max-w-7xl mx-auto relative z-10 text-center">
                <div className="inline-flex items-center space-x-2 bg-white/10 backdrop-blur-md px-4 py-1.5 rounded-full text-xs font-bold mb-4 shadow-sm">
                  <Sparkles className="w-3.5 h-3.5 text-yellow-300" />
                  <span>Dhangadhi's #1 Room & Flat Finder</span>
                </div>
                <h1 className="text-3xl sm:text-5xl font-black tracking-tight mb-4">
                  धनगढीमा कोठा वा फ्ल्याट खोज्दै हुनुहुन्छ?
                </h1>
                <p className="text-base sm:text-lg text-red-100 max-w-2xl mx-auto mb-8 font-medium">
                  Connect directly with Gharbetis (Landlords) across Campus Road, Traffic Chowk, Hasanpur, Parkmod, and more. No brokers!
                </p>

                {/* Search Bar */}
                <div className="max-w-3xl mx-auto bg-white p-3 rounded-2xl shadow-2xl flex flex-col md:flex-row items-center gap-2">
                  <div className="flex-1 flex items-center px-3 py-2 w-full bg-gray-50 rounded-xl border border-gray-100">
                    <Search className="w-5 h-5 text-gray-400 mr-2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search by Tole, title, amenities..."
                      className="w-full bg-transparent text-sm text-gray-900 focus:outline-none placeholder-gray-400"
                    />
                  </div>

                  <div className="w-full md:w-48">
                    <select
                      value={selectedTole}
                      onChange={(e) => setSelectedTole(e.target.value)}
                      className="w-full p-3 bg-gray-50 border border-gray-100 rounded-xl text-xs font-semibold text-gray-700 focus:outline-none"
                    >
                      <option value="">All Toles / Areas</option>
                      {toleOptions.map(t => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </div>

                  <button
                    onClick={fetchRooms}
                    className="w-full md:w-auto bg-red-600 hover:bg-red-700 text-white font-bold px-8 py-3 rounded-xl text-sm shadow-md transition-all"
                  >
                    Search
                  </button>
                </div>
              </div>
            </div>

            {/* Filters Section */}
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
              <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center space-x-2 text-xs font-bold text-gray-700">
                    <SlidersHorizontal className="w-4 h-4 text-red-600" />
                    <span>NPR Price Range:</span>
                  </div>
                  <input
                    type="number"
                    value={minRent}
                    onChange={(e) => setMinRent(e.target.value)}
                    placeholder="Min NPR"
                    className="w-28 p-2 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-red-500"
                  />
                  <span className="text-gray-400">-</span>
                  <input
                    type="number"
                    value={maxRent}
                    onChange={(e) => setMaxRent(e.target.value)}
                    placeholder="Max NPR"
                    className="w-28 p-2 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-red-500"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <select
                    value={selectedRoomType}
                    onChange={(e) => setSelectedRoomType(e.target.value)}
                    className="p-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 focus:outline-none"
                  >
                    <option value="">All Room Types</option>
                    <option value="Single Room">Single Room</option>
                    <option value="1RK Flat">1RK Flat</option>
                    <option value="2BHK Flat">2BHK Flat</option>
                    <option value="Hostel Room">Hostel Room</option>
                  </select>

                  {/* List / Map View Toggle */}
                  <div className="bg-gray-100 p-1 rounded-xl flex items-center space-x-1">
                    <button
                      onClick={() => setViewMode('list')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${viewMode === 'list' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-900'}`}
                    >
                      List View
                    </button>
                    <button
                      onClick={() => setViewMode('map')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${viewMode === 'map' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-900'}`}
                    >
                      Map View
                    </button>
                  </div>

                  {(minRent || maxRent || selectedTole || selectedRoomType || searchQuery) && (
                    <button
                      onClick={() => {
                        setMinRent('');
                        setMaxRent('');
                        setSelectedTole('');
                        setSelectedRoomType('');
                        setSearchQuery('');
                      }}
                      className="text-xs text-red-600 font-bold hover:underline px-2"
                    >
                      Clear Filters
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Room Listings Grid */}
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-16">
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-xl font-bold text-gray-900">
                  Available Rooms & Flats in Dhangadhi ({filteredRooms.length})
                </h2>
              </div>

              {loading ? (
                <div className="text-center py-20 text-gray-400 font-medium">Loading available rooms...</div>
              ) : roomsError ? (
                <div className="text-center py-20 bg-white rounded-3xl border border-red-100">
                  <Home className="w-12 h-12 text-red-200 mx-auto mb-3" />
                  <h3 className="text-base font-bold text-gray-800">Could not load rooms</h3>
                  <p className="text-xs text-gray-500 mt-1 mb-4">{roomsError}</p>
                  <button
                    onClick={fetchRooms}
                    className="bg-red-600 hover:bg-red-700 text-white font-bold px-5 py-2.5 rounded-xl text-sm shadow-sm transition-all"
                  >
                    Retry
                  </button>
                </div>
              ) : filteredRooms.length === 0 ? (
                <div className="text-center py-20 bg-white rounded-3xl border border-dashed border-gray-200">
                  <Home className="w-12 h-12 text-gray-300 mx-auto mb-3" />
                  <h3 className="text-base font-bold text-gray-800">
                    {rooms.length === 0 ? 'No rooms available right now' : 'No rooms found matching your criteria'}
                  </h3>
                  <p className="text-xs text-gray-500 mt-1 mb-4">
                    {rooms.length === 0
                      ? 'Check back later for new listings in Dhangadhi.'
                      : 'Try adjusting your price range or Tole/Area filter.'}
                  </p>
                </div>
              ) : viewMode === 'map' ? (
                <div className="bg-white p-4 rounded-3xl border border-gray-100 shadow-sm">
                  <div className="h-[600px] rounded-2xl overflow-hidden z-0">
                    <MapContainer center={[28.6942, 80.5898]} zoom={14} style={{ height: '100%', width: '100%' }}>
                      <TileLayer
                        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                      />
                      {filteredRooms.filter(r => hasValidCoords(r.latitude, r.longitude)).map(room => (
                        <Marker key={room.id} position={[Number(room.latitude), Number(room.longitude)]}>
                          <Popup>
                            <div className="p-1 space-y-2 max-w-xs">
                              {room.photos && room.photos[0] && (
                                <img src={room.photos[0]} alt="" className="w-full h-24 object-cover rounded-lg" />
                              )}
                              <div>
                                <h4 className="font-bold text-gray-900 text-xs">{room.title}</h4>
                                <p className="text-[11px] text-gray-500">{room.tole_area}</p>
                                <p className="text-xs font-black text-red-600 mt-1">NPR {room.rent.toLocaleString()} /mo</p>
                              </div>
                              <button
                                onClick={() => setSelectedRoom(room)}
                                className="w-full bg-red-600 text-white font-bold py-1.5 rounded-lg text-xs"
                              >
                                View Details
                              </button>
                            </div>
                          </Popup>
                        </Marker>
                      ))}
                    </MapContainer>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {filteredRooms.map(room => (
                    <RoomCard
                      key={room.id}
                      room={room}
                      onSelectRoom={(r) => setSelectedRoom(r)}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="bg-gray-900 text-white py-12 border-t border-gray-800 mt-auto">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex items-center space-x-3">
            <div className="bg-red-600 text-white p-2 rounded-xl text-xl font-bold">🏠</div>
            <div>
              <h3 className="font-black text-lg">Dhangadhi Ko Kotha</h3>
              <p className="text-xs text-gray-400">Connecting Gharbetis and Bhada Basne in Dhangadhi, Kailali.</p>
            </div>
          </div>
          <p className="text-xs text-gray-500">© 2026 Dhangadhi Ko Kotha. All rights reserved.</p>
        </div>
      </footer>

      {/* Auth Modal */}
      <AuthModal
        isOpen={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
        onLogin={handleLogin}
        onRegister={handleRegister}
      />

      {/* Room Detail Modal */}
      <RoomDetailModal
        room={selectedRoom}
        isOpen={Boolean(selectedRoom)}
        onClose={() => setSelectedRoom(null)}
        user={user}
        onSendInquiry={handleSendInquiry}
      />
    </div>
  );
}
