import React, { useState, useEffect, useRef } from 'react';
import { API_URL } from '../config';
import { Plus, Edit, Trash2, CheckCircle, MapPin, MessageSquare, Shield, Home, X, Sparkles, Navigation, Upload, ImagePlus, AlertCircle } from 'lucide-react';
import { MapContainer, TileLayer, Marker, useMap, useMapEvents } from 'react-leaflet';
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
  Pending: { label: 'Pending Verification', color: 'bg-amber-500 text-white' },
  Verified: { label: 'Verified', color: 'bg-emerald-500 text-white' },
  Rejected: { label: 'Rejected', color: 'bg-red-500 text-white' },
  'Under Review': { label: 'Under Review', color: 'bg-blue-500 text-white' }
};
const AVAILABILITY_STYLES = {
  Available: 'bg-emerald-500 text-white',
  Rented: 'bg-amber-500 text-white'
};

const MAX_PHOTOS = 5;
const MAX_DIMENSION = 1600;
const TARGET_QUALITY = 0.8;
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // must match backend upload limit
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function isFiniteCoord(value) {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string' && value.trim() === '') return false;
  const n = Number(value);
  return Number.isFinite(n);
}

function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`Could not read image: ${file.name}`)); };
    img.src = url;
  });
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

function extForType(type) {
  if (type === 'image/png') return 'png';
  if (type === 'image/webp') return 'webp';
  return 'jpg';
}

async function compressImage(file) {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    throw new Error(`${file.name}: unsupported type. Use JPEG, PNG, or WebP.`);
  }
  const img = await loadImageFromFile(file);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) throw new Error(`${file.name}: invalid image dimensions.`);

  const scale = Math.min(1, MAX_DIMENSION / srcW, MAX_DIMENSION / srcH);
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));

  // Skip recompression only for already-small WebP files that are within dimensions and within size limit.
  const alreadySmallWebp = scale === 1 && file.type === 'image/webp' && file.size <= 300 * 1024 && file.size <= MAX_UPLOAD_BYTES;
  if (alreadySmallWebp) return file;

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(`${file.name}: could not process image.`);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  let blob = await canvasToBlob(canvas, 'image/webp', TARGET_QUALITY);
  // Some browsers return PNG (or another type) when WebP encoding is unsupported; only accept actual WebP.
  if (!blob || blob.type !== 'image/webp') {
    blob = await canvasToBlob(canvas, 'image/jpeg', TARGET_QUALITY);
  }
  if (!blob) {
    throw new Error(`${file.name}: image compression failed. Please try a different photo.`);
  }

  // If compression made it bigger but the original is already within dims and under the upload limit, keep original.
  if (scale === 1 && blob.size > file.size && ALLOWED_IMAGE_TYPES.includes(file.type) && file.size <= MAX_UPLOAD_BYTES) {
    return file;
  }

  const outType = blob.type;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(outType)) {
    throw new Error(`${file.name}: unsupported compressed image format (${outType || 'unknown'}).`);
  }

  const finalFileSize = blob.size;
  if (finalFileSize > MAX_UPLOAD_BYTES) {
    throw new Error(`${file.name}: compressed image is still over 5 MB. Please choose a smaller photo.`);
  }

  const baseName = (file.name || 'photo').replace(/\.[^.]+$/, '').slice(0, 80) || 'photo';
  return new File([blob], `${baseName}.${extForType(outType)}`, { type: outType, lastModified: Date.now() });
}

function hasValidCoords(lat, lng) {
  return isFiniteCoord(lat) && isFiniteCoord(lng);
}

function RecenterOnGps({ latitude, longitude, recenterNonce }) {
  const map = useMap();

  useEffect(() => {
    if (recenterNonce === 0) return;
    if (!hasValidCoords(latitude, longitude)) return;
    map.setView([Number(latitude), Number(longitude)], map.getZoom(), { animate: true });
  }, [recenterNonce, latitude, longitude, map]);

  return null;
}

function LocationPicker({ latitude, longitude, setLatitude, setLongitude, onUseMyLocation, recenterNonce }) {
  const center = [28.6942, 80.5898];

  function LocationEvents() {
    useMapEvents({
      click(e) {
        setLatitude(e.latlng.lat);
        setLongitude(e.latlng.lng);
      },
    });
    return null;
  }

  const coordsSelected = hasValidCoords(latitude, longitude);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="block text-xs font-semibold text-gray-700">Pin Location on Map (Click to place pin)</label>
        <div className="flex items-center space-x-3">
          <button
            type="button"
            onClick={onUseMyLocation}
            className="bg-red-50 hover:bg-red-100 text-red-600 px-2.5 py-1 rounded-lg text-xs font-bold transition-all flex items-center space-x-1"
          >
            <Navigation className="w-3 h-3" />
            <span>Use My Location (only if you are at the property)</span>
          </button>
          <span className="text-[11px] text-gray-500">
            {coordsSelected ? `${Number(latitude).toFixed(4)}, ${Number(longitude).toFixed(4)}` : 'Location not selected'}
          </span>
        </div>
      </div>
      <div className="h-48 rounded-xl overflow-hidden border border-gray-200 z-0 relative">
        <MapContainer center={center} zoom={14} style={{ height: '100%', width: '100%' }}>
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <LocationEvents />
          <RecenterOnGps latitude={latitude} longitude={longitude} recenterNonce={recenterNonce} />
          {coordsSelected && (
            <Marker position={[Number(latitude), Number(longitude)]} />
          )}
        </MapContainer>
      </div>
    </div>
  );
}

export default function GharbetiDashboard({ user, token }) {
  const [rooms, setRooms] = useState([]);
  const [inquiries, setInquiries] = useState([]);
  const [activeSubTab, setActiveSubTab] = useState('rooms'); // 'rooms' or 'inquiries'
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState(null);

  // Form state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [rent, setRent] = useState('');
  const [toleArea, setToleArea] = useState('Campus Road');
  const [roomType, setRoomType] = useState('Single Room');
  const [amenities, setAmenities] = useState('Water, WiFi, Bike Parking');
  const [existingPhotos, setExistingPhotos] = useState([]); // URLs already saved
  const [newPhotoItems, setNewPhotoItems] = useState([]); // {id, file, previewUrl, status, uploadedUrl, error}
  const [photoError, setPhotoError] = useState('');
  const [uploadState, setUploadState] = useState({ active: false, phase: '', current: 0, total: 0 });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const fileInputRef = useRef(null);
  const newPhotoItemsRef = useRef([]);
  const [availabilityStatus, setAvailabilityStatus] = useState('Available');
  const [tenantPreference, setTenantPreference] = useState('Any');
  const [waterType, setWaterType] = useState('24hr Boring');
  const [electricityRate, setElectricityRate] = useState('13');
  const [latitude, setLatitude] = useState(null);
  const [longitude, setLongitude] = useState(null);
  const [recenterNonce, setRecenterNonce] = useState(0);
  const [formError, setFormError] = useState('');

  const toleOptions = [
    'Campus Road',
    'Traffic Chowk',
    'Hasanpur',
    'Parkmod',
    'Malika',
    'Boradaha',
    'Santoshi Tole',
    'Bhasakund',
    'Shivaji Chowk',
    'Main Road'
  ];

  useEffect(() => {
    fetchMyRooms();
    fetchInquiries();
  }, []);

  const fetchMyRooms = async () => {
    try {
      const res = await fetch(`${API_URL}/api/gharbeti/rooms`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const text = await res.text();
      const data = text ? JSON.parse(text) : [];
      setRooms(data);
    } catch (err) {
      console.error(err);
    }
  };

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

  useEffect(() => {
    newPhotoItemsRef.current = newPhotoItems;
  }, [newPhotoItems]);

  useEffect(() => {
    return () => {
      newPhotoItemsRef.current.forEach((item) => {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      });
    };
  }, []);

  const totalPhotoCount = existingPhotos.length + newPhotoItems.length;

  const revokeNewPhotoPreviews = (items) => {
    items.forEach((item) => {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    });
  };

  const handlePhotoSelect = async (e) => {
    const selected = Array.from(e.target.files || []);
    if (e.target) e.target.value = '';
    if (selected.length === 0) return;

    setPhotoError('');

    const availableSlots = MAX_PHOTOS - (existingPhotos.length + newPhotoItems.length);
    if (availableSlots <= 0) {
      setPhotoError(`You can upload up to ${MAX_PHOTOS} photos per room. Remove a photo to add another.`);
      return;
    }

    const accepted = selected.slice(0, availableSlots);
    const rejectedCount = selected.length - accepted.length;
    const typeRejected = accepted.filter((f) => !ALLOWED_IMAGE_TYPES.includes(f.type));
    const validFiles = accepted.filter((f) => ALLOWED_IMAGE_TYPES.includes(f.type));

    if (typeRejected.length > 0) {
      setPhotoError('Only JPEG, PNG, and WebP images are allowed.');
    }
    if (rejectedCount > 0) {
      setPhotoError(`You can upload up to ${MAX_PHOTOS} photos per room. Some files were not added.`);
    }
    if (validFiles.length === 0) return;

    setUploadState({ active: true, phase: 'compressing', current: 0, total: validFiles.length });
    const prepared = [];
    for (let i = 0; i < validFiles.length; i++) {
      const file = validFiles[i];
      setUploadState({ active: true, phase: 'compressing', current: i + 1, total: validFiles.length });
      try {
        const compressed = await compressImage(file);
        prepared.push({
          id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 8)}`,
          file: compressed,
          previewUrl: URL.createObjectURL(compressed),
          status: 'ready',
          uploadedUrl: '',
          error: ''
        });
      } catch (err) {
        prepared.push({
          id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 8)}`,
          file: null,
          previewUrl: '',
          status: 'error',
          uploadedUrl: '',
          error: err.message || `Failed to process ${file.name}`
        });
      }
    }

    setNewPhotoItems((prev) => [...prev, ...prepared]);
    const hadError = prepared.some((p) => p.status === 'error');
    if (hadError) {
      setPhotoError('Some images could not be processed. Remove them or try different files.');
    }
    setUploadState({ active: false, phase: '', current: 0, total: 0 });
  };

  const removeExistingPhoto = (index) => {
    setExistingPhotos((prev) => prev.filter((_, i) => i !== index));
    setPhotoError('');
  };

  const removeNewPhoto = (id) => {
    setNewPhotoItems((prev) => {
      const item = prev.find((p) => p.id === id);
      if (item && item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
    setPhotoError('');
  };

  const uploadSinglePhoto = async (item) => {
    const formData = new FormData();
    formData.append('photo', item.file);
    const res = await fetch(`${API_URL}/api/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: formData
    });
    const text = await res.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = { error: text || 'Upload failed' }; }
    if (!res.ok) throw new Error(data.error || 'Upload failed');
    if (!data.url) throw new Error('Upload did not return a photo URL');
    return data.url;
  };

  const uploadPendingPhotos = async (items) => {
    const pending = items.filter((it) => it.status !== 'uploaded' && it.file);
    const total = items.filter((it) => it.file).length;
    let completed = items.filter((it) => it.status === 'uploaded' && it.uploadedUrl).length;

    setUploadState({ active: true, phase: 'uploading', current: completed, total });

    const nextItems = [...items];
    for (let i = 0; i < nextItems.length; i++) {
      const item = nextItems[i];
      if (!item.file || item.status === 'uploaded') continue;
      nextItems[i] = { ...item, status: 'uploading', error: '' };
      setNewPhotoItems([...nextItems]);
      try {
        const url = await uploadSinglePhoto(item);
        completed += 1;
        nextItems[i] = { ...nextItems[i], status: 'uploaded', uploadedUrl: url, error: '' };
        setNewPhotoItems([...nextItems]);
        setUploadState({ active: true, phase: 'uploading', current: completed, total });
      } catch (err) {
        nextItems[i] = { ...nextItems[i], status: 'error', error: err.message || 'Upload failed' };
        setNewPhotoItems([...nextItems]);
        setUploadState({ active: false, phase: '', current: completed, total });
        return { ok: false, items: nextItems, error: err.message || 'Upload failed' };
      }
    }

    setUploadState({ active: true, phase: 'done', current: total, total });
    return { ok: true, items: nextItems };
  };

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      setFormError('Geolocation is not supported by your browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLatitude(position.coords.latitude);
        setLongitude(position.coords.longitude);
        setRecenterNonce((n) => n + 1);
        setFormError('');
      },
      (error) => {
        setFormError('Unable to retrieve your location: ' + error.message);
      }
    );
  };

  const handleOpenAdd = () => {
    setEditingRoom(null);
    setTitle('');
    setDescription('');
    setRent('');
    setToleArea('Campus Road');
    setRoomType('Single Room');
    setAmenities('Water, WiFi, Bike Parking');
    revokeNewPhotoPreviews(newPhotoItemsRef.current);
    setExistingPhotos([]);
    setNewPhotoItems([]);
    setPhotoError('');
    setUploadState({ active: false, phase: '', current: 0, total: 0 });
    setIsSubmitting(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setAvailabilityStatus('Available');
    setTenantPreference('Any');
    setWaterType('24hr Boring');
    setElectricityRate('13');
    setLatitude(null);
    setLongitude(null);
    setRecenterNonce(0);
    setFormError('');
    setIsModalOpen(true);
  };

  const handleOpenEdit = (room) => {
    setEditingRoom(room);
    setTitle(room.title);
    setDescription(room.description || '');
    setRent(room.rent);
    setToleArea(room.tole_area);
    setRoomType(room.room_type || 'Single Room');
    setAmenities(room.amenities ? room.amenities.join(', ') : '');
    revokeNewPhotoPreviews(newPhotoItemsRef.current);
    setExistingPhotos(Array.isArray(room.photos) ? room.photos.filter(Boolean) : []);
    setNewPhotoItems([]);
    setPhotoError('');
    setUploadState({ active: false, phase: '', current: 0, total: 0 });
    setIsSubmitting(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setAvailabilityStatus(room.availability_status || 'Available');
    setTenantPreference(room.tenant_preference || 'Any');
    setWaterType(room.water_type || '24hr Boring');
    setElectricityRate(room.electricity_rate !== undefined ? String(room.electricity_rate) : '13');
    setLatitude(isFiniteCoord(room.latitude) ? room.latitude : null);
    setLongitude(isFiniteCoord(room.longitude) ? room.longitude : null);
    setRecenterNonce(0);
    setFormError('');
    setIsModalOpen(true);
  };

  const handleSubmitRoom = async (e) => {
    e.preventDefault();
    if (isSubmitting || uploadState.active) return;
    setFormError('');
    setPhotoError('');

    const latProvided = latitude !== null && latitude !== undefined && String(latitude).trim() !== '';
    const lngProvided = longitude !== null && longitude !== undefined && String(longitude).trim() !== '';

    if (!latProvided || !lngProvided) {
      setFormError('Please select a property location on the map (both latitude and longitude are required).');
      return;
    }

    const latVal = Number(latitude);
    const lngVal = Number(longitude);
    if (!Number.isFinite(latVal) || latVal < -90 || latVal > 90 || !Number.isFinite(lngVal) || lngVal < -180 || lngVal > 180) {
      setFormError('Invalid property coordinates. Please pick a valid location on the map.');
      return;
    }

    if (existingPhotos.length + newPhotoItems.length > MAX_PHOTOS) {
      setPhotoError(`You can upload up to ${MAX_PHOTOS} photos per room.`);
      return;
    }

    const hasProcessingErrors = newPhotoItems.some((item) => item.status === 'error' && !item.uploadedUrl);
    if (hasProcessingErrors) {
      setPhotoError('Please remove images with errors before publishing.');
      return;
    }

    setIsSubmitting(true);
    try {
      let currentItems = [...newPhotoItemsRef.current];
      const pendingCount = currentItems.filter((it) => it.file && it.status !== 'uploaded').length;
      if (pendingCount > 0) {
        const result = await uploadPendingPhotos(currentItems);
        if (!result.ok) {
          setPhotoError(`Photo upload failed: ${result.error}. Fix or remove the failed photo, then try again. Already uploaded photos will not be re-uploaded.`);
          return;
        }
        currentItems = result.items;
      } else {
        setUploadState({ active: false, phase: '', current: 0, total: 0 });
      }

      const uploadedUrls = currentItems
        .filter((it) => it.uploadedUrl)
        .map((it) => it.uploadedUrl);
      const finalPhotos = [...existingPhotos, ...uploadedUrls];

      const payload = {
        title,
        description,
        rent: Number(rent),
        tole_area: toleArea,
        room_type: roomType,
        amenities: amenities.split(',').map(s => s.trim()).filter(Boolean),
        photos: finalPhotos,
        availability_status: availabilityStatus,
        tenant_preference: tenantPreference,
        water_type: waterType,
        electricity_rate: Number(electricityRate),
        latitude: latVal,
        longitude: lngVal
      };

      const url = editingRoom ? `${API_URL}/api/rooms/${editingRoom.id}` : `${API_URL}/api/rooms`;
      const method = editingRoom ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      const text = await res.text();
      let errData = {};
      try { errData = text ? JSON.parse(text) : {}; } catch { errData = { error: text || 'Failed to save room' }; }
      if (!res.ok) {
        throw new Error(errData.error || 'Failed to save room');
      }

      revokeNewPhotoPreviews(newPhotoItemsRef.current);
      setNewPhotoItems([]);
      setExistingPhotos([]);
      setIsModalOpen(false);
      fetchMyRooms();
    } catch (err) {
      setFormError(err.message || 'Failed to save room');
    } finally {
      setIsSubmitting(false);
      setUploadState((prev) => (prev.phase === 'done' ? { active: false, phase: '', current: 0, total: 0 } : prev.active && prev.phase === 'uploading' ? prev : { active: false, phase: '', current: 0, total: 0 }));
    }
  };

  const handleDeleteRoom = async (id) => {
    if (!confirm('Are you sure you want to delete this room listing?')) return;
    try {
      const res = await fetch(`${API_URL}/api/rooms/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      const text = await res.text();
      const data = text ? JSON.parse(text) : {};
      if (!res.ok) throw new Error(data.error || 'Failed to delete');
      fetchMyRooms();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleToggleStatus = async (room) => {
    const newAvailability = room.availability_status === 'Available' ? 'Rented' : 'Available';
    try {
      const res = await fetch(`${API_URL}/api/rooms/${room.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ availability_status: newAvailability })
      });
      const text = await res.text();
      const data = text ? JSON.parse(text) : {};
      if (!res.ok) throw new Error(data.error || 'Failed to update status');
      fetchMyRooms();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleRefreshRoom = async (room) => {
    try {
      const res = await fetch(`${API_URL}/api/rooms/${room.id}/refresh`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      const text = await res.text();
      const data = text ? JSON.parse(text) : {};
      if (!res.ok) throw new Error(data.error || 'Failed to refresh listing');
      fetchMyRooms();
      alert('Listing refreshed successfully!');
    } catch (err) {
      alert(err.message);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Top Banner */}
      <div className="bg-gradient-to-r from-red-600 to-red-800 rounded-3xl p-6 md:p-8 text-white shadow-lg mb-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2 bg-white/10 backdrop-blur-md px-3 py-1 rounded-full text-xs font-semibold w-fit mb-3">
            <Shield className="w-3.5 h-3.5 text-red-200" />
            <span>Gharbeti (Landlord) Portal</span>
          </div>
          <h2 className="text-2xl md:text-3xl font-black">Welcome, {user.name}</h2>
          <p className="text-red-100 text-sm mt-1">Manage your room & flat listings and check tenant inquiries across Dhangadhi.</p>
        </div>
        <button
          onClick={handleOpenAdd}
          className="bg-white text-red-700 hover:bg-red-50 font-bold px-6 py-3 rounded-2xl text-sm shadow-md transition-all flex items-center space-x-2"
        >
          <Plus className="w-4 h-4" />
          <span>Add New Room</span>
        </button>
      </div>

      {/* Tabs */}
      <div className="flex space-x-4 border-b border-gray-200 mb-8">
        <button
          onClick={() => setActiveSubTab('rooms')}
          className={`pb-3 font-bold text-sm border-b-2 transition-all flex items-center space-x-2 ${activeSubTab === 'rooms' ? 'border-red-600 text-red-600' : 'border-transparent text-gray-500 hover:text-gray-900'}`}
        >
          <Home className="w-4 h-4" />
          <span>My Room Listings ({rooms.length})</span>
        </button>
        <button
          onClick={() => setActiveSubTab('inquiries')}
          className={`pb-3 font-bold text-sm border-b-2 transition-all flex items-center space-x-2 ${activeSubTab === 'inquiries' ? 'border-red-600 text-red-600' : 'border-transparent text-gray-500 hover:text-gray-900'}`}
        >
          <MessageSquare className="w-4 h-4" />
          <span>Tenant Inquiries ({inquiries.length})</span>
        </button>
      </div>

      {/* Rooms Tab */}
      {activeSubTab === 'rooms' && (
        <div>
          {rooms.length === 0 ? (
            <div className="text-center py-16 bg-white rounded-3xl border border-dashed border-gray-200">
              <Home className="w-12 h-12 text-gray-300 mx-auto mb-3" />
              <h3 className="text-base font-bold text-gray-800">No rooms listed yet</h3>
              <p className="text-xs text-gray-500 mt-1 mb-4">Click below to add your first room or flat in Dhangadhi.</p>
              <button
                onClick={handleOpenAdd}
                className="bg-red-600 text-white font-semibold px-5 py-2.5 rounded-xl text-xs"
              >
                Add Room Listing
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {rooms.map(room => (
                <div key={room.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden flex flex-col justify-between">
                  <div>
                    <div className="relative h-44 bg-gray-100">
                      <img
                        src={room.photos && room.photos.length > 0 ? room.photos[0] : 'https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=800&q=80'}
                        alt={room.title}
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute top-3 left-3 flex flex-col gap-1">
                        <button
                          onClick={() => handleToggleStatus(room)}
                          className={`px-3 py-1 rounded-full text-xs font-bold shadow-sm transition-transform active:scale-95 ${AVAILABILITY_STYLES[room.availability_status] || AVAILABILITY_STYLES.Available}`}
                        >
                          {room.availability_status || 'Available'} (Click to toggle)
                        </button>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${VERIFICATION_STYLES[room.verification_status]?.color || 'bg-gray-400 text-white'}`}>
                          {VERIFICATION_STYLES[room.verification_status]?.label || 'Pending Verification'}
                        </span>
                      </div>
                    </div>
                    <div className="p-5">
                      <div className="flex items-center space-x-1 text-xs text-red-600 font-bold mb-1">
                        <MapPin className="w-3.5 h-3.5" />
                        <span>{room.tole_area}, Dhangadhi</span>
                      </div>
                      <h3 className="font-bold text-gray-900 text-base mb-1 line-clamp-1">{room.title}</h3>
                      <p className="text-gray-500 text-xs mb-3 line-clamp-2">{room.description}</p>
                      <div className="text-lg font-black text-gray-900">
                        NPR {room.rent.toLocaleString()} <span className="text-xs font-normal text-gray-500">/mo</span>
                      </div>
                    </div>
                  </div>

                  <div className="px-5 py-3 bg-gray-50 border-t border-gray-100 flex items-center justify-between">
                    <button
                      onClick={() => handleRefreshRoom(room)}
                      className="px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-600 rounded-xl text-xs font-bold transition-all flex items-center space-x-1"
                      title="Refresh listing freshness"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Refresh</span>
                    </button>
                    <div className="flex items-center space-x-2">
                      <button
                        onClick={() => handleOpenEdit(room)}
                        className="p-2 text-gray-600 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition-all"
                        title="Edit"
                      >
                        <Edit className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDeleteRoom(room.id)}
                        className="p-2 text-gray-600 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all"
                        title="Delete"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Inquiries Tab */}
      {activeSubTab === 'inquiries' && (
        <div>
          {inquiries.length === 0 ? (
            <div className="text-center py-16 bg-white rounded-3xl border border-dashed border-gray-200">
              <MessageSquare className="w-12 h-12 text-gray-300 mx-auto mb-3" />
              <h3 className="text-base font-bold text-gray-800">No inquiries yet</h3>
              <p className="text-xs text-gray-500 mt-1">When tenants send messages about your rooms, they will appear here.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {inquiries.map(inq => (
                <div key={inq.id} className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center space-x-2">
                      <span className="bg-red-50 text-red-700 px-2.5 py-0.5 rounded-md text-xs font-bold">
                        {inq.room_title}
                      </span>
                      <span className="text-xs text-gray-400">({inq.tole_area}, NPR {inq.rent}/mo)</span>
                    </div>
                    <p className="text-sm font-medium text-gray-800 bg-gray-50 p-3 rounded-xl border border-gray-100 mt-2">
                      "{inq.message}"
                    </p>
                    <p className="text-[11px] text-gray-400 pt-1">
                      Received from: <strong className="text-gray-700">{inq.sender_name}</strong> | Phone: <strong className="text-gray-700">{inq.sender_phone || inq.phone || 'N/A'}</strong> | Email: {inq.sender_email}
                    </p>
                  </div>
                  <div className="flex items-center space-x-2">
                    <a
                      href={`tel:${inq.sender_phone || inq.phone}`}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-4 py-2 rounded-xl text-xs transition-all shadow-sm"
                    >
                      Call Tenant
                    </a>
                    <a
                      href={`https://wa.me/977${(inq.sender_phone || inq.phone || '').replace(/\D/g, '')}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="bg-green-500 hover:bg-green-600 text-white font-semibold px-4 py-2 rounded-xl text-xs transition-all shadow-sm"
                    >
                      WhatsApp
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Add / Edit Room Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden border border-gray-100 my-8">
            <div className="bg-gradient-to-r from-red-600 to-red-700 px-6 py-4 text-white flex items-center justify-between">
              <h3 className="text-base font-bold">{editingRoom ? 'Edit Room Listing' : 'Add New Room Listing'}</h3>
              <button onClick={() => setIsModalOpen(false)} className="text-white/80 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitRoom} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              {formError && (
                <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-xl text-xs font-medium">
                  {formError}
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Room Title</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Spacious 1RK Flat near Campus Road"
                  className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-red-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Monthly Rent (NPR)</label>
                  <input
                    type="number"
                    required
                    value={rent}
                    onChange={(e) => setRent(e.target.value)}
                    placeholder="e.g. 7500"
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-red-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Dhangadhi Tole / Area</label>
                  <select
                    value={toleArea}
                    onChange={(e) => setToleArea(e.target.value)}
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-red-500"
                  >
                    {toleOptions.map(t => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Room Type</label>
                  <select
                    value={roomType}
                    onChange={(e) => setRoomType(e.target.value)}
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-red-500"
                  >
                    <option value="Single Room">Single Room</option>
                    <option value="1RK Flat">1RK Flat</option>
                    <option value="2BHK Flat">2BHK Flat</option>
                    <option value="Hostel Room">Hostel Room</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Availability</label>
                  <select
                    value={availabilityStatus}
                    onChange={(e) => setAvailabilityStatus(e.target.value)}
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-red-500"
                  >
                    <option value="Available">Available</option>
                    <option value="Rented">Rented</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Amenities (comma separated)</label>
                <input
                  type="text"
                  value={amenities}
                  onChange={(e) => setAmenities(e.target.value)}
                  placeholder="Water, WiFi, Bike Parking, Attached Bath"
                  className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-red-500"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Tenant Pref</label>
                  <select
                    value={tenantPreference}
                    onChange={(e) => setTenantPreference(e.target.value)}
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-red-500"
                  >
                    <option value="Any">Any</option>
                    <option value="Student/Bachelor">Student/Bachelor</option>
                    <option value="Family">Family</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Water Type</label>
                  <select
                    value={waterType}
                    onChange={(e) => setWaterType(e.target.value)}
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-red-500"
                  >
                    <option value="24hr Boring">24hr Boring</option>
                    <option value="Drinking + Boring">Drinking + Boring</option>
                    <option value="Scheduled">Scheduled</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Electricity (NPR/u)</label>
                  <input
                    type="number"
                    step="0.5"
                    value={electricityRate}
                    onChange={(e) => setElectricityRate(e.target.value)}
                    placeholder="13"
                    className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-red-500"
                  />
                </div>
              </div>

              <div>
                <LocationPicker
                  latitude={latitude}
                  longitude={longitude}
                  setLatitude={setLatitude}
                  setLongitude={setLongitude}
                  onUseMyLocation={handleUseMyLocation}
                  recenterNonce={recenterNonce}
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-semibold text-gray-700">Room Photos (up to {MAX_PHOTOS})</label>
                  <span className="text-[11px] text-gray-500">{totalPhotoCount}/{MAX_PHOTOS}</span>
                </div>
                <p className="text-[11px] text-gray-500 mb-2">Select multiple images. They are compressed in your browser before upload.</p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={handlePhotoSelect}
                  disabled={isSubmitting || uploadState.active || totalPhotoCount >= MAX_PHOTOS}
                  className="w-full text-xs text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-red-50 file:text-red-700 hover:file:bg-red-100 disabled:opacity-60"
                />

                {uploadState.active && (
                  <div className="mt-2 flex items-center gap-2 text-xs text-red-700 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
                    <Upload className="w-3.5 h-3.5 flex-shrink-0" />
                    <span className="font-medium">
                      {uploadState.phase === 'compressing' && `Compressing images... (${uploadState.current}/${uploadState.total})`}
                      {uploadState.phase === 'uploading' && `Uploading photos (${uploadState.current}/${uploadState.total})...`}
                      {uploadState.phase === 'done' && `Upload complete (${uploadState.total}/${uploadState.total}).`}
                    </span>
                  </div>
                )}

                {photoError && (
                  <div className="mt-2 flex items-start gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                    <AlertCircle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                    <span>{photoError}</span>
                  </div>
                )}

                {(existingPhotos.length > 0 || newPhotoItems.length > 0) ? (
                  <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {existingPhotos.map((url, index) => (
                      <div key={`existing-${index}-${url}`} className="relative rounded-xl overflow-hidden border border-gray-200 bg-gray-50">
                        <img src={url} alt={`Room photo ${index + 1}`} className="w-full h-24 object-cover" />
                        <div className="absolute top-1 left-1 bg-black/60 text-white text-[10px] px-1.5 py-0.5 rounded">Saved</div>
                        <button
                          type="button"
                          onClick={() => removeExistingPhoto(index)}
                          disabled={isSubmitting || uploadState.active}
                          className="absolute top-1 right-1 bg-white/90 hover:bg-white text-gray-700 rounded-full p-1 shadow disabled:opacity-50"
                          aria-label="Remove saved photo"
                          title="Remove photo"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                    {newPhotoItems.map((item, index) => (
                      <div key={item.id} className="relative rounded-xl overflow-hidden border border-gray-200 bg-gray-50">
                        {item.previewUrl ? (
                          <img src={item.previewUrl} alt={`New photo ${index + 1}`} className="w-full h-24 object-cover" />
                        ) : (
                          <div className="w-full h-24 flex items-center justify-center text-gray-400 bg-gray-100">
                            <ImagePlus className="w-5 h-5" />
                          </div>
                        )}
                        <div className={`absolute top-1 left-1 text-white text-[10px] px-1.5 py-0.5 rounded ${item.status === 'uploaded' ? 'bg-emerald-600' : item.status === 'error' ? 'bg-red-600' : item.status === 'uploading' ? 'bg-blue-600' : 'bg-gray-700/80'}`}>
                          {item.status === 'uploaded' ? 'Uploaded' : item.status === 'error' ? 'Error' : item.status === 'uploading' ? 'Uploading' : 'Ready'}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeNewPhoto(item.id)}
                          disabled={isSubmitting || uploadState.active}
                          className="absolute top-1 right-1 bg-white/90 hover:bg-white text-gray-700 rounded-full p-1 shadow disabled:opacity-50"
                          aria-label="Remove selected photo"
                          title="Remove photo"
                        >
                          <X className="w-3 h-3" />
                        </button>
                        {item.error && (
                          <div className="p-1.5 text-[10px] text-red-700 bg-red-50 border-t border-red-100 line-clamp-2">{item.error}</div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="mt-3 border border-dashed border-gray-200 rounded-xl p-4 text-center text-xs text-gray-500 bg-gray-50">
                    No photos selected yet. Adding photos helps tenants trust your listing.
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Description</label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Write details about water supply, electricity, surroundings..."
                  className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-red-500"
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting || uploadState.active}
                className="w-full bg-red-600 hover:bg-red-700 text-white font-semibold py-3 rounded-xl text-xs shadow-md transition-all mt-4 disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {uploadState.active
                  ? (uploadState.phase === 'compressing'
                    ? `Compressing images... (${uploadState.current}/${uploadState.total})`
                    : uploadState.phase === 'uploading'
                      ? `Uploading photos (${uploadState.current}/${uploadState.total})...`
                      : 'Processing photos...')
                  : isSubmitting
                    ? 'Saving listing...'
                    : (editingRoom ? 'Update Room Listing' : 'Publish Room Listing')}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
