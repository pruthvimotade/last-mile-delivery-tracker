import { Link } from "react-router-dom";
import { Package, Truck, LayoutDashboard } from "lucide-react";

export function LandingPage() {
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col justify-center items-center p-4">
      <div className="max-w-4xl w-full text-center mb-12">
        <h1 className="text-4xl font-extrabold text-gray-900 mb-4 tracking-tight">
          Last-Mile Delivery Platform
        </h1>
        <p className="text-lg text-gray-600">
          Enterprise-grade logistics management and real-time tracking
        </p>
      </div>

      <div className="grid md:grid-cols-2 gap-8 max-w-4xl w-full">
        {/* Customer Portal */}
        <div className="bg-white rounded-2xl shadow-xl p-8 border border-gray-100 hover:shadow-2xl transition-shadow duration-300 flex flex-col items-center">
          <div className="bg-blue-50 p-4 rounded-full mb-6">
            <Package className="w-12 h-12 text-blue-600" />
          </div>
          <h2 className="text-2xl font-bold text-gray-900 mb-2">Customer Portal</h2>
          <p className="text-gray-500 text-center mb-8">
            Create orders, track deliveries in real-time, and manage your profile.
          </p>
          <div className="flex flex-col w-full gap-4 mt-auto">
            <Link
              to="/login"
              className="w-full py-3 px-4 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg text-center transition-colors"
            >
              Customer Login
            </Link>
            <Link
              to="/register"
              className="w-full py-3 px-4 bg-white border-2 border-blue-600 text-blue-600 hover:bg-blue-50 font-semibold rounded-lg text-center transition-colors"
            >
              Create Account
            </Link>
          </div>
        </div>

        {/* Operations Portal */}
        <div className="bg-gray-900 rounded-2xl shadow-xl p-8 border border-gray-800 hover:shadow-2xl transition-shadow duration-300 flex flex-col items-center">
          <div className="bg-gray-800 p-4 rounded-full mb-6">
            <Truck className="w-12 h-12 text-indigo-400" />
          </div>
          <h2 className="text-2xl font-bold text-white mb-2">Operations Portal</h2>
          <p className="text-gray-400 text-center mb-8">
            For Agents, Dispatchers, Warehouse Staff, and System Administrators.
          </p>
          <div className="flex flex-col w-full gap-4 mt-auto">
            <Link
              to="/login"
              className="w-full py-3 px-4 bg-indigo-500 hover:bg-indigo-600 text-white font-semibold rounded-lg text-center transition-colors flex items-center justify-center gap-2"
            >
              <LayoutDashboard className="w-5 h-5" />
              Staff Login
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
