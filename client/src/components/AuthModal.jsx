import React, { useState } from 'react';
import { X, Mail, Lock, User, Phone, Shield, UserCheck } from 'lucide-react';

export default function AuthModal({ isOpen, onClose, onLogin, onRegister }) {
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState('bhada_basne'); // 'gharbeti' or 'bhada_basne'
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email.trim())) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (!isLogin) {
      const cleanPhone = phone.trim();
      if (cleanPhone && !/^9[78]\d{8}$/.test(cleanPhone)) {
        setError('Invalid Nepali phone number (must be 10 digits starting with 97 or 98).');
        return;
      }
    }

    setLoading(true);
    try {
      if (isLogin) {
        await onLogin(email, password);
      } else {
        await onRegister({ name, email, password, role, phone });
      }
      onClose();
    } catch (err) {
      let msg = err.message || 'Authentication failed';
      if (msg.includes('Failed to fetch') || msg.includes('NetworkError') || msg.includes('network')) {
        msg = 'Cannot connect to backend server. Please make sure the server is running on port 5000.';
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-gray-100 animate-in fade-in zoom-in duration-200">
        <div className="bg-gradient-to-r from-red-600 to-red-700 px-6 py-4 text-white flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold">
              {isLogin ? 'Welcome Back to Dhangadhi Ko Kotha' : 'Join Dhangadhi Ko Kotha'}
            </h3>
            <p className="text-xs text-red-100">
              {isLogin ? 'Login to access your account' : 'Register as Gharbeti or Bhada Basne'}
            </p>
          </div>
          <button onClick={onClose} className="text-white/80 hover:text-white p-1 rounded-lg">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6">
          <div className="flex bg-gray-100 p-1 rounded-xl mb-5">
            <button
              type="button"
              onClick={() => { setIsLogin(true); setError(''); }}
              className={`flex-1 py-2 text-sm font-semibold rounded-lg transition-all ${isLogin ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-900'}`}
            >
              Login
            </button>
            <button
              type="button"
              onClick={() => { setIsLogin(false); setError(''); }}
              className={`flex-1 py-2 text-sm font-semibold rounded-lg transition-all ${!isLogin ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-900'}`}
            >
              Register
            </button>
          </div>

          {isLogin ? (
            <div className="mb-4 rounded-xl border border-blue-100 bg-blue-50 px-4 py-3">
              <p className="text-xs leading-relaxed text-blue-800">
                Administrators, Gharbetis, and Bhada Basne use this same login form. Your account type is detected automatically.
              </p>
            </div>
          ) : (
            <div className="mb-4 rounded-xl border border-amber-100 bg-amber-50 px-4 py-3">
              <p className="text-xs leading-relaxed text-amber-800">
                Creating a new public account? Choose whether you are looking for a room or listing a room.
              </p>
            </div>
          )}

          {error && (
            <div className="mb-4 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-xs font-medium">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {!isLogin && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Full Name</label>
                  <div className="relative">
                    <User className="w-4 h-4 text-gray-400 absolute left-3 top-3" />
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Ramesh Shrestha"
                      className="w-full pl-9 pr-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Phone Number (Nepal)</label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-gray-400 absolute left-3 top-3" />
                    <input
                      type="text"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="e.g. 9848412345"
                      className="w-full pl-9 pr-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Choose your account type</label>
                  <p className="text-[11px] text-gray-500 mb-2">Select the option that best describes you.</p>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setRole('bhada_basne')}
                      className={`flex flex-col items-center p-3 rounded-xl border text-center transition-all ${role === 'bhada_basne' ? 'border-red-600 bg-red-50 text-red-900' : 'border-gray-200 hover:bg-gray-50'}`}
                    >
                      <UserCheck className="w-5 h-5 text-red-600 mb-1" />
                      <span className="text-xs font-bold">Bhada Basne</span>
                      <span className="text-[10px] text-gray-500 leading-tight">Looking for rooms</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setRole('gharbeti')}
                      className={`flex flex-col items-center p-3 rounded-xl border text-center transition-all ${role === 'gharbeti' ? 'border-red-600 bg-red-50 text-red-900' : 'border-gray-200 hover:bg-gray-50'}`}
                    >
                      <Shield className="w-5 h-5 text-red-600 mb-1" />
                      <span className="text-xs font-bold">Gharbeti</span>
                      <span className="text-[10px] text-gray-500 leading-tight">Listing rooms/flats</span>
                    </button>
                  </div>
                  <p className="mt-2 text-[11px] text-gray-500 leading-relaxed">
                    Admin accounts are created separately and cannot register publicly.
                  </p>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Email Address</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-gray-400 absolute left-3 top-3" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="yourname@gmail.com"
                  className="w-full pl-9 pr-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Password (min 8 chars)</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-gray-400 absolute left-3 top-3" />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="********"
                  className="w-full pl-9 pr-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-red-600 hover:bg-red-700 text-white font-semibold py-3 rounded-xl text-sm shadow-md transition-all mt-2 disabled:opacity-50"
            >
              {loading ? 'Processing...' : (isLogin ? 'Login' : 'Create Account')}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
