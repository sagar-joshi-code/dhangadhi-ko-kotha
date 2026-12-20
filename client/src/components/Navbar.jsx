import React from 'react';
import { Home, User, LogOut, Shield, UserCheck, MessageSquare } from 'lucide-react';

export default function Navbar({ user, onOpenAuth, onLogout, activeTab, setActiveTab }) {
  return (
    <header className="bg-white shadow-sm sticky top-0 z-40 border-b border-gray-100">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
        <div className="flex items-center space-x-3 cursor-pointer" onClick={() => setActiveTab('home')}>
          <div className="bg-red-600 text-white p-2 rounded-xl shadow-md flex items-center justify-center font-bold text-xl">
            🏠
          </div>
          <div>
            <h1 className="text-xl font-black text-gray-900 tracking-tight">
              Dhangadhi <span className="text-red-600">Ko Kotha</span>
            </h1>
            <p className="text-xs text-gray-500 font-medium">धनगढीको कोठा - Find Rooms & Flats</p>
          </div>
        </div>

        <nav className="hidden md:flex items-center space-x-6">
          <button
            onClick={() => setActiveTab('home')}
            className={`font-medium text-sm transition-colors ${activeTab === 'home' ? 'text-red-600 font-semibold' : 'text-gray-600 hover:text-gray-900'}`}
          >
            Browse Rooms
          </button>
          {user && user.role === 'gharbeti' && (
            <button
              onClick={() => setActiveTab('gharbeti')}
              className={`font-medium text-sm transition-colors flex items-center space-x-1 ${activeTab === 'gharbeti' ? 'text-red-600 font-semibold' : 'text-gray-600 hover:text-gray-900'}`}
            >
              <Shield className="w-4 h-4 text-red-600" />
              <span>Gharbeti Dashboard</span>
            </button>
          )}
          {user && user.role === 'admin' && (
            <button
              onClick={() => setActiveTab('admin')}
              className={`font-medium text-sm transition-colors flex items-center space-x-1 ${activeTab === 'admin' ? 'text-red-600 font-semibold' : 'text-gray-600 hover:text-gray-900'}`}
            >
              <Shield className="w-4 h-4 text-purple-600" />
              <span>Admin Moderation</span>
            </button>
          )}
          {user && user.role === 'bhada_basne' && (
            <button
              onClick={() => setActiveTab('tenant')}
              className={`font-medium text-sm transition-colors flex items-center space-x-1 ${activeTab === 'tenant' ? 'text-red-600 font-semibold' : 'text-gray-600 hover:text-gray-900'}`}
            >
              <MessageSquare className="w-4 h-4 text-blue-600" />
              <span>My Inquiries</span>
            </button>
          )}
        </nav>

        <div className="flex items-center space-x-4">
          {user ? (
            <div className="flex items-center space-x-3 bg-gray-50 py-1.5 px-3 rounded-full border border-gray-200">
              <div className="flex items-center space-x-2">
                <div className="w-8 h-8 rounded-full bg-red-100 text-red-700 flex items-center justify-center font-bold text-sm">
                  {user.name.charAt(0).toUpperCase()}
                </div>
                <div className="text-left hidden sm:block">
                  <p className="text-xs font-bold text-gray-900 leading-tight">{user.name}</p>
                  <p className="text-[10px] text-red-600 font-semibold capitalize">
                    {user.role === 'gharbeti' ? 'Gharbeti (Landlord)' : 'Bhada Basne (Tenant)'}
                  </p>
                </div>
              </div>
              <button
                onClick={onLogout}
                title="Logout"
                className="p-1.5 text-gray-400 hover:text-red-600 transition-colors"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              onClick={onOpenAuth}
              className="bg-red-600 hover:bg-red-700 text-white font-semibold px-5 py-2 rounded-xl text-sm shadow-md transition-all flex items-center space-x-2"
            >
              <User className="w-4 h-4" />
              <span>Login / Register</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
