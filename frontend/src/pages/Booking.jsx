import { useState, useEffect } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { useQuery, useMutation } from 'react-query'
import axios from 'axios'
import { ArrowLeft, Clock, MapPin, Calendar, Users, CreditCard } from 'lucide-react'
import { format } from 'date-fns'
import { useAuth } from '../contexts/AuthContext'
import toast from 'react-hot-toast'

const fetchEvent = async (eventId) => {
  const response = await axios.get(`/api/events/${eventId}`);
  return response.data.event;
};

const lockSeats = async ({ eventId, seats }) => {
  const response = await axios.post('/api/bookings/lock-seats', { eventId, seats });
  return response.data;
};

const createBooking = async ({ eventId, seats, paymentId, paymentMethod }) => {
  const response = await axios.post('/api/bookings', { eventId, seats, paymentId, paymentMethod });
  return response.data;
};

export default function Booking() {
  const { eventId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  
  const [selectedSeats, setSelectedSeats] = useState([]);
  const [lockedSeats, setLockedSeats] = useState([]);
  const [lockExpiry, setLockExpiry] = useState(null);
  const [timeRemaining, setTimeRemaining] = useState(0);
  const [step, setStep] = useState('select'); // 'select', 'locked', 'payment', 'confirmed'
  const [paymentMethod, setPaymentMethod] = useState('');
  const [paymentData, setPaymentData] = useState(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [selectedBank, setSelectedBank] = useState('SBI');
  const [customerId, setCustomerId] = useState('');
  const [netbankingOtp, setNetbankingOtp] = useState('');
  const [upiId, setUpiId] = useState('');
  const [utrNumber, setUtrNumber] = useState('');
  const [demoSmsOtp, setDemoSmsOtp] = useState(null);
  const [cardDetails, setCardDetails] = useState({
    number: '',
    expiry: '',
    cvv: '',
    name: '',
    otp: ''
  });

  const { data: event, isLoading, error } = useQuery(
    ['event', eventId],
    () => fetchEvent(eventId),
    { enabled: !!eventId }
  );

  const lockSeatsMutation = useMutation(lockSeats, {
    onSuccess: (data) => {
      setLockedSeats(data.lockedSeats);
      setLockExpiry(new Date(data.lockExpiry));
      setStep('locked');
      toast.success('Seats locked successfully! Complete payment within 15 minutes.');
    },
    onError: (error) => {
      toast.error(error.response?.data?.message || 'Failed to lock seats');
    }
  });

  const createBookingMutation = useMutation(createBooking, {
    onSuccess: (data) => {
      setStep('confirmed');
      toast.success('Booking confirmed successfully!');
      setTimeout(() => {
        navigate('/profile');
      }, 3000);
    },
    onError: (error) => {
      toast.error(error.response?.data?.message || 'Booking failed');
    }
  });

  // Timer for locked seats
  useEffect(() => {
    if (lockExpiry && step === 'locked') {
      const timer = setInterval(() => {
        const now = new Date();
        const remaining = Math.max(0, lockExpiry.getTime() - now.getTime());
        setTimeRemaining(remaining);
        
        if (remaining === 0) {
          setStep('select');
          setSelectedSeats([]);
          setLockedSeats([]);
          setLockExpiry(null);
          toast.error('Seat lock expired. Please select seats again.');
        }
      }, 1000);

      return () => clearInterval(timer);
    }
  }, [lockExpiry, step]);

  const handleSeatClick = (seat) => {
    if (step !== 'select') return;
    if (seat.status === 'booked') return;
    if (seat.status === 'locked' && new Date(seat.lockedUntil) > new Date()) return;

    const seatId = `${seat.row}-${seat.number}`;
    const isSelected = selectedSeats.some(s => `${s.row}-${s.number}` === seatId);

    if (isSelected) {
      setSelectedSeats(selectedSeats.filter(s => `${s.row}-${s.number}` !== seatId));
    } else {
      if (selectedSeats.length >= 10) {
        toast.error('Maximum 10 seats can be selected');
        return;
      }
      setSelectedSeats([...selectedSeats, seat]);
    }
  };

  const handleLockSeats = () => {
    if (selectedSeats.length === 0) {
      toast.error('Please select at least one seat');
      return;
    }

    const seatsToLock = selectedSeats.map(seat => ({
      row: seat.row,
      number: seat.number
    }));

    lockSeatsMutation.mutate({ eventId, seats: seatsToLock });
  };

  const finalizeVerifiedBooking = (verifiedPaymentId, method) => {
    const seatsToBook = lockedSeats.map(seat => ({
      row: seat.row,
      number: seat.number
    }));

    createBookingMutation.mutate({
      eventId,
      seats: seatsToBook,
      paymentId: verifiedPaymentId,
      paymentMethod: method
    });
  };

  const handlePayment = async () => {
    if (!paymentMethod) {
      toast.error('Please select a payment method');
      return;
    }

    setIsProcessing(true);

    try {
      const totalAmount = lockedSeats.reduce((sum, seat) => sum + seat.price, 0);
      const orderRes = await axios.post('/api/payments/create-order', {
        amount: totalAmount,
        currency: 'INR',
        paymentMethod
      });

      const serverPaymentData = orderRes.data.paymentData;

      if (paymentMethod === 'card' && !serverPaymentData.mockMode && typeof window.Razorpay === 'function') {
        const options = {
          key: serverPaymentData.key,
          amount: serverPaymentData.amount,
          currency: serverPaymentData.currency || 'INR',
          name: 'E-Ticket Booking Portal',
          description: `${event.title} (${lockedSeats.length} seat${lockedSeats.length > 1 ? 's' : ''})`,
          order_id: serverPaymentData.orderId,
          prefill: {
            name: user?.name || '',
            email: user?.email || '',
            contact: user?.mobile || ''
          },
          theme: { color: '#2563eb' },
          handler: async (rzpResponse) => {
            try {
              const verifyRes = await axios.post('/api/payments/verify', {
                paymentMethod: 'card',
                paymentData: rzpResponse
              });
              if (verifyRes.data.success) {
                toast.success('Razorpay payment verified!');
                finalizeVerifiedBooking(verifyRes.data.paymentId, 'card');
              }
            } catch (err) {
              toast.error(err.response?.data?.message || 'Razorpay payment verification failed');
            }
          },
          modal: {
            ondismiss: () => {
              toast.error('Payment cancelled');
              setIsProcessing(false);
            }
          }
        };
        const rzp = new window.Razorpay(options);
        rzp.open();
        return;
      }

      setPaymentData(serverPaymentData);
      setDemoSmsOtp(null);
      setCustomerId('');
      setNetbankingOtp('');
      setUpiId('');
      setUtrNumber('');
      setCardDetails({ number: '', expiry: '', cvv: '', name: '', otp: '' });
      if (paymentMethod === 'netbanking' && serverPaymentData.bankOptions?.length) {
        setSelectedBank(serverPaymentData.bankOptions[0].code);
      }
      setStep('payment');
    } catch (error) {
      toast.error(error.response?.data?.message || 'Could not initialize payment gateway');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRequestDemoOtp = async () => {
    if (!paymentData) return;
    const sessionId = paymentMethod === 'card' ? paymentData.orderId : paymentData.transactionId;
    try {
      const res = await axios.post('/api/payments/send-demo-otp', { sessionId });
      if (res.data.success) {
        setDemoSmsOtp(res.data.demoOtp);
        toast.success(`Demo Bank SMS OTP sent: ${res.data.demoOtp}`);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to send demo OTP');
    }
  };

  const handleSimulatePaymentFailure = () => {
    toast.error('Transaction declined by bank gateway! No seat was booked.');
    setDemoSmsOtp(null);
    setStep('locked');
  };

  const handleConfirmGatewayPayment = async (e) => {
    if (e) e.preventDefault();
    if (!paymentData) return;
    setIsProcessing(true);

    try {
      let verifyPayload = {};
      if (paymentMethod === 'card') {
        const cleanDigits = cardDetails.number.replace(/\s+/g, '');
        if (cleanDigits.length < 13 || !cardDetails.expiry || cardDetails.cvv.length < 3 || !cardDetails.name.trim()) {
          toast.error('Enter complete card number, expiry, CVV, and cardholder name');
          setIsProcessing(false);
          return;
        }
        if (!cardDetails.otp.trim()) {
          toast.error('Click "Send OTP" and enter the 6-digit Bank OTP');
          setIsProcessing(false);
          return;
        }
        verifyPayload = {
          razorpay_order_id: paymentData.orderId,
          razorpay_payment_id: `pay_demo_${Date.now()}`,
          mockMode: true,
          cardNumber: cleanDigits,
          expiry: cardDetails.expiry.trim(),
          cvv: cardDetails.cvv.trim(),
          otp: cardDetails.otp.trim()
        };
      } else if (paymentMethod === 'netbanking') {
        if (customerId.trim().length < 4 || !netbankingOtp.trim()) {
          toast.error('Enter Customer ID and request/enter the 6-digit Bank OTP');
          setIsProcessing(false);
          return;
        }
        verifyPayload = {
          bankCode: selectedBank,
          customerId: customerId.trim(),
          transactionId: paymentData.transactionId,
          otp: netbankingOtp.trim()
        };
      } else if (paymentMethod === 'qr') {
        if (!/^[\w.-]{2,}@[a-zA-Z]{2,}$/.test(upiId.trim())) {
          toast.error('Enter a valid UPI ID (e.g., rajak@okicici)');
          setIsProcessing(false);
          return;
        }
        if (!/^\d{12}$/.test(utrNumber.trim())) {
          toast.error('Enter a valid 12-digit UPI UTR / Reference number');
          setIsProcessing(false);
          return;
        }
        verifyPayload = {
          transactionId: paymentData.transactionId,
          upiId: upiId.trim(),
          utr: utrNumber.trim()
        };
      }

      const verifyRes = await axios.post('/api/payments/verify', {
        paymentMethod,
        paymentData: verifyPayload
      });

      if (verifyRes.data.success) {
        toast.success('Payment verified successfully!');
        finalizeVerifiedBooking(verifyRes.data.paymentId, paymentMethod);
      }
    } catch (error) {
      toast.error(error.response?.data?.message || 'Payment verification failed');
    } finally {
      setIsProcessing(false);
    }
  };

  const formatTime = (milliseconds) => {
    const minutes = Math.floor(milliseconds / 60000);
    const seconds = Math.floor((milliseconds % 60000) / 1000);
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
  };

  const getTotalAmount = () => {
    const seats = step === 'select' ? selectedSeats : lockedSeats;
    return seats.reduce((sum, seat) => sum + seat.price, 0);
  };

  if (isLoading) {
    return (
      <div className="animate-pulse space-y-6">
        <div className="h-8 bg-gray-300 rounded w-1/4"></div>
        <div className="h-64 bg-gray-300 rounded"></div>
      </div>
    );
  }

  if (error || !event) {
    return (
      <div className="text-center py-12">
        <p className="text-red-600 mb-4">Event not found or error loading event details.</p>
        <Link to="/events" className="text-blue-600 hover:underline">
          ← Back to Events
        </Link>
      </div>
    );
  }

  // Group seats by row for display
  const seatsByRow = event.seats?.reduce((acc, seat) => {
    if (!acc[seat.row]) acc[seat.row] = [];
    acc[seat.row].push(seat);
    return acc;
  }, {}) || {};

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <Link 
          to={`/events/${eventId}`}
          className="inline-flex items-center text-blue-600 hover:text-blue-800"
        >
          <ArrowLeft className="w-4 h-4 mr-2" />
          Back to Event Details
        </Link>
        
        {step === 'locked' && (
          <div className="flex items-center bg-orange-100 text-orange-800 px-4 py-2 rounded-lg">
            <Clock className="w-4 h-4 mr-2" />
            Time remaining: {formatTime(timeRemaining)}
          </div>
        )}
      </div>

      {/* Event Info */}
      <div className="bg-white rounded-lg shadow-md p-6">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-2xl font-bold mb-2">{event.title}</h1>
            <div className="flex items-center space-x-6 text-gray-600">
              <div className="flex items-center">
                <Calendar className="w-4 h-4 mr-2" />
                {format(new Date(event.dateTime), 'MMM dd, yyyy')}
              </div>
              <div className="flex items-center">
                <Clock className="w-4 h-4 mr-2" />
                {format(new Date(event.dateTime), 'h:mm a')}
              </div>
              <div className="flex items-center">
                <MapPin className="w-4 h-4 mr-2" />
                {event.venue.name}, {event.venue.city}
              </div>
            </div>
          </div>
          <div className="flex items-center space-x-2">
            {event.releaseDate && (
              <span className="px-3 py-1 bg-indigo-100 text-indigo-800 text-sm rounded-full">
                Released: {format(new Date(event.releaseDate), 'MMM dd, yyyy')}
              </span>
            )}
            <span className="px-3 py-1 bg-blue-100 text-blue-800 text-sm rounded-full">
              {event.category}
            </span>
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        {/* Seat Selection */}
        <div className="lg:col-span-2">
          <div className="bg-white rounded-lg shadow-md p-6">
            <h2 className="text-xl font-semibold mb-4">Select Your Seats</h2>
            
            {/* Screen/Stage */}
            <div className="text-center mb-6">
              <div className="inline-block bg-gray-800 text-white px-8 py-2 rounded-t-lg">
                SCREEN / STAGE
              </div>
            </div>

            {/* Seat Map */}
            <div className="space-y-3 max-w-4xl mx-auto">
              {Object.keys(seatsByRow).sort().map(row => (
                <div key={row} className="flex items-center justify-center space-x-2">
                  <span className="w-8 text-center text-sm font-medium text-gray-600">
                    {row}
                  </span>
                  <div className="flex space-x-1">
                    {seatsByRow[row]
                      .sort((a, b) => a.number - b.number)
                      .map(seat => {
                        const seatId = `${seat.row}-${seat.number}`;
                        const isSelected = selectedSeats.some(s => `${s.row}-${s.number}` === seatId);
                        const isLocked = lockedSeats.some(s => `${s.row}-${s.number}` === seatId);
                        
                        let seatClass = 'w-8 h-8 rounded border-2 cursor-pointer transition-colors text-xs flex items-center justify-center font-medium ';
                        
                        if (seat.status === 'booked') {
                          seatClass += 'bg-red-500 border-red-600 text-white cursor-not-allowed';
                        } else if (seat.status === 'locked' && new Date(seat.lockedUntil) > new Date() && !isLocked) {
                          seatClass += 'bg-orange-300 border-orange-400 text-orange-800 cursor-not-allowed';
                        } else if (isSelected || isLocked) {
                          seatClass += 'bg-blue-500 border-blue-600 text-white';
                        } else {
                          // Available seat colors by category
                          if (seat.category === 'Platinum') {
                            seatClass += 'bg-yellow-200 border-yellow-400 text-yellow-800 hover:bg-yellow-300';
                          } else if (seat.category === 'Gold') {
                            seatClass += 'bg-orange-200 border-orange-400 text-orange-800 hover:bg-orange-300';
                          } else {
                            seatClass += 'bg-gray-200 border-gray-400 text-gray-800 hover:bg-gray-300';
                          }
                        }

                        return (
                          <button
                            key={seatId}
                            className={seatClass}
                            onClick={() => handleSeatClick(seat)}
                            disabled={seat.status === 'booked' || (seat.status === 'locked' && new Date(seat.lockedUntil) > new Date() && !isLocked) || step !== 'select'}
                            title={`${seat.row}${seat.number} - ${seat.category} - ₹${seat.price}`}
                          >
                            {seat.number}
                          </button>
                        );
                      })}
                  </div>
                </div>
              ))}
            </div>

            {/* Legend */}
            <div className="flex justify-center space-x-6 mt-6 text-sm">
              <div className="flex items-center">
                <div className="w-4 h-4 bg-yellow-200 border border-yellow-400 rounded mr-2"></div>
                Platinum
              </div>
              <div className="flex items-center">
                <div className="w-4 h-4 bg-orange-200 border border-orange-400 rounded mr-2"></div>
                Gold
              </div>
              <div className="flex items-center">
                <div className="w-4 h-4 bg-gray-200 border border-gray-400 rounded mr-2"></div>
                Silver
              </div>
              <div className="flex items-center">
                <div className="w-4 h-4 bg-blue-500 border border-blue-600 rounded mr-2"></div>
                Selected
              </div>
              <div className="flex items-center">
                <div className="w-4 h-4 bg-red-500 border border-red-600 rounded mr-2"></div>
                Booked
              </div>
              <div className="flex items-center">
                <div className="w-4 h-4 bg-orange-300 border border-orange-400 rounded mr-2"></div>
                Locked
              </div>
            </div>
          </div>
        </div>

        {/* Booking Summary */}
        <div className="space-y-6">
          {/* Selected Seats */}
          <div className="bg-white rounded-lg shadow-md p-6">
            <h3 className="text-lg font-semibold mb-4">
              {step === 'select' ? 'Selected Seats' : 'Locked Seats'}
            </h3>
            
            {(step === 'select' ? selectedSeats : lockedSeats).length === 0 ? (
              <p className="text-gray-500 text-center py-4">No seats selected</p>
            ) : (
              <div className="space-y-2">
                {(step === 'select' ? selectedSeats : lockedSeats).map(seat => (
                  <div key={`${seat.row}-${seat.number}`} className="flex justify-between items-center py-2 border-b">
                    <div>
                      <span className="font-medium">{seat.row}{seat.number}</span>
                      <span className="text-sm text-gray-600 ml-2">({seat.category})</span>
                    </div>
                    <span className="font-medium">₹{seat.price}</span>
                  </div>
                ))}
                
                <div className="flex justify-between items-center pt-2 border-t-2 font-semibold text-lg">
                  <span>Total</span>
                  <span>₹{getTotalAmount()}</span>
                </div>
              </div>
            )}
          </div>

          {/* Customer Info */}
          <div className="bg-white rounded-lg shadow-md p-6">
            <h3 className="text-lg font-semibold mb-4">Customer Details</h3>
            <div className="space-y-2 text-sm">
              <div><strong>Name:</strong> {user?.name}</div>
              <div><strong>Email:</strong> {user?.email}</div>
              <div><strong>Mobile:</strong> {user?.mobile}</div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="space-y-3">
            {step === 'select' && (
              <button
                onClick={handleLockSeats}
                disabled={selectedSeats.length === 0 || lockSeatsMutation.isLoading}
                className="w-full bg-blue-600 text-white py-3 px-4 rounded-lg font-semibold hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed transition-colors"
              >
                {lockSeatsMutation.isLoading ? 'Locking Seats...' : `Lock ${selectedSeats.length} Seat${selectedSeats.length !== 1 ? 's' : ''}`}
              </button>
            )}

            {step === 'locked' && (
              <div className="space-y-4">
                <h4 className="font-semibold">Select Payment Method</h4>
                <div className="space-y-3">
                  <label className={`flex items-center p-3 border-2 rounded-lg cursor-pointer transition-colors ${
                    paymentMethod === 'netbanking' ? 'border-blue-500 bg-blue-50' : 'border-gray-300'
                  }`}>
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="netbanking"
                      checked={paymentMethod === 'netbanking'}
                      onChange={(e) => setPaymentMethod(e.target.value)}
                      className="sr-only"
                    />
                    <div className="flex items-center">
                      <span className="text-2xl mr-3">🏦</span>
                      <div>
                        <div className="font-medium">Net Banking</div>
                        <div className="text-sm text-gray-600">Pay using your bank account</div>
                      </div>
                    </div>
                  </label>

                  <label className={`flex items-center p-3 border-2 rounded-lg cursor-pointer transition-colors ${
                    paymentMethod === 'qr' ? 'border-blue-500 bg-blue-50' : 'border-gray-300'
                  }`}>
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="qr"
                      checked={paymentMethod === 'qr'}
                      onChange={(e) => setPaymentMethod(e.target.value)}
                      className="sr-only"
                    />
                    <div className="flex items-center">
                      <span className="text-2xl mr-3">📱</span>
                      <div>
                        <div className="font-medium">UPI QR Code</div>
                        <div className="text-sm text-gray-600">Scan QR code with any UPI app</div>
                      </div>
                    </div>
                  </label>

                  <label className={`flex items-center p-3 border-2 rounded-lg cursor-pointer transition-colors ${
                    paymentMethod === 'card' ? 'border-blue-500 bg-blue-50' : 'border-gray-300'
                  }`}>
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="card"
                      checked={paymentMethod === 'card'}
                      onChange={(e) => setPaymentMethod(e.target.value)}
                      className="sr-only"
                    />
                    <div className="flex items-center">
                      <span className="text-2xl mr-3">💳</span>
                      <div>
                        <div className="font-medium">Credit/Debit Card</div>
                        <div className="text-sm text-gray-600">Pay using your card</div>
                      </div>
                    </div>
                  </label>
                </div>

                <button
                  onClick={handlePayment}
                  disabled={!paymentMethod || isProcessing || createBookingMutation.isLoading}
                  className="w-full bg-green-600 text-white py-3 px-4 rounded-lg font-semibold hover:bg-green-700 disabled:bg-gray-400 disabled:cursor-not-allowed transition-colors flex items-center justify-center"
                >
                  <CreditCard className="w-4 h-4 mr-2" />
                  {isProcessing || createBookingMutation.isLoading ? 'Processing Payment...' : `Pay ₹${getTotalAmount()}`}
                </button>
              </div>
            )}

            {step === 'payment' && paymentData && (
              <div className="bg-white rounded-lg shadow-md p-6 space-y-4 border border-blue-200">
                {demoSmsOtp && (
                  <div className="bg-amber-50 border border-amber-300 text-amber-900 px-3 py-2 rounded-md text-xs">
                    <strong>Simulated Bank SMS:</strong> Your 6-digit OTP for ₹{paymentMethod === 'card' ? Math.round(paymentData.amount / 100) : paymentData.amount} is <span className="font-mono font-bold text-sm">{demoSmsOtp}</span>
                  </div>
                )}

                {paymentMethod === 'netbanking' && (
                  <form onSubmit={handleConfirmGatewayPayment} className="space-y-3">
                    <div className="bg-blue-50 p-3 rounded-lg flex justify-between items-center">
                      <div>
                        <h4 className="font-semibold text-blue-900">Net Banking Gateway (Demo)</h4>
                        <p className="text-xs text-blue-700">Txn: {paymentData.transactionId}</p>
                      </div>
                      <span className="font-bold text-blue-800">₹{paymentData.amount}</span>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">Select Bank</label>
                      <select
                        value={selectedBank}
                        onChange={(e) => setSelectedBank(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                      >
                        {paymentData.bankOptions?.map((bank) => (
                          <option key={bank.code} value={bank.code}>
                            {bank.logo} {bank.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">Customer ID / User ID</label>
                      <input
                        type="text"
                        value={customerId}
                        onChange={(e) => setCustomerId(e.target.value)}
                        placeholder="Enter bank customer ID (e.g., SBI9981)"
                        required
                        className="w-full px-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">6-Digit Bank OTP</label>
                      <div className="flex space-x-2">
                        <input
                          type="text"
                          value={netbankingOtp}
                          onChange={(e) => setNetbankingOtp(e.target.value)}
                          placeholder="Enter 6-digit OTP"
                          maxLength={6}
                          required
                          className="w-full px-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <button
                          type="button"
                          onClick={handleRequestDemoOtp}
                          className="px-3 py-2 bg-blue-100 text-blue-700 text-xs font-semibold rounded-md hover:bg-blue-200 whitespace-nowrap"
                        >
                          Send OTP
                        </button>
                      </div>
                    </div>

                    <div className="flex space-x-2 pt-1">
                      <button
                        type="button"
                        onClick={handleSimulatePaymentFailure}
                        className="w-1/3 bg-red-50 text-red-700 border border-red-200 py-2 rounded-lg text-xs font-semibold hover:bg-red-100"
                      >
                        Simulate Fail
                      </button>
                      <button
                        type="submit"
                        disabled={isProcessing || createBookingMutation.isLoading}
                        className="w-2/3 bg-green-600 text-white py-2 px-4 rounded-lg font-semibold hover:bg-green-700 disabled:bg-gray-400"
                      >
                        {isProcessing || createBookingMutation.isLoading ? 'Verifying...' : `Verify & Pay ₹${paymentData.amount}`}
                      </button>
                    </div>
                  </form>
                )}

                {paymentMethod === 'qr' && (
                  <form onSubmit={handleConfirmGatewayPayment} className="space-y-3 text-center">
                    <div className="bg-green-50 p-3 rounded-lg">
                      <h4 className="font-semibold text-green-900">UPI QR Payment Gateway (Demo)</h4>
                      <p className="text-xs text-green-700 mt-0.5">Scan QR & enter your 12-digit UTR to verify</p>
                    </div>
                    <div className="bg-white p-3 rounded-lg border-2 border-dashed border-gray-300 mx-auto inline-flex flex-col items-center">
                      {paymentData.qrImageDataUrl ? (
                        <img src={paymentData.qrImageDataUrl} alt="UPI Payment QR Code" className="w-40 h-40" />
                      ) : (
                        <div className="text-5xl py-8">📱</div>
                      )}
                      <p className="text-xs font-medium text-gray-700 mt-1">UPI: {paymentData.merchantId}</p>
                      <p className="text-sm font-bold text-gray-900">Amount: ₹{paymentData.amount}</p>
                    </div>
                    <div className="text-left space-y-2">
                      <div>
                        <label className="block text-xs font-medium text-gray-700 mb-1">Your UPI ID</label>
                        <input
                          type="text"
                          value={upiId}
                          onChange={(e) => setUpiId(e.target.value)}
                          placeholder="e.g., rajak@okicici"
                          required
                          className="w-full px-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-700 mb-1">12-Digit UPI UTR / Ref Number</label>
                        <input
                          type="text"
                          value={utrNumber}
                          onChange={(e) => setUtrNumber(e.target.value)}
                          placeholder="Enter 12-digit UTR (e.g., 412345678901)"
                          maxLength={12}
                          required
                          className="w-full px-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500"
                        />
                      </div>
                    </div>
                    <div className="flex space-x-2 pt-1">
                      <button
                        type="button"
                        onClick={handleSimulatePaymentFailure}
                        className="w-1/3 bg-red-50 text-red-700 border border-red-200 py-2 rounded-lg text-xs font-semibold hover:bg-red-100"
                      >
                        Simulate Fail
                      </button>
                      <button
                        type="submit"
                        disabled={isProcessing || createBookingMutation.isLoading}
                        className="w-2/3 bg-green-600 text-white py-2 px-4 rounded-lg font-semibold hover:bg-green-700 disabled:bg-gray-400"
                      >
                        {isProcessing || createBookingMutation.isLoading ? 'Verifying UTR...' : 'Verify UPI Payment'}
                      </button>
                    </div>
                  </form>
                )}

                {paymentMethod === 'card' && (
                  <form onSubmit={handleConfirmGatewayPayment} className="space-y-3">
                    <div className="bg-blue-600 text-white p-3 rounded-lg flex justify-between items-center">
                      <div>
                        <div className="text-xs uppercase tracking-wider opacity-85">Razorpay Demo Checkout</div>
                        <div className="font-semibold text-sm">Order: {paymentData.orderId}</div>
                      </div>
                      <span className="text-lg font-bold">₹{Math.round(paymentData.amount / 100)}</span>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">
                        Card Number <span className="text-gray-400">(Test Visa: 4111 1111 1111 1111)</span>
                      </label>
                      <input
                        type="text"
                        value={cardDetails.number}
                        onChange={(e) => setCardDetails({ ...cardDetails, number: e.target.value })}
                        placeholder="XXXX XXXX XXXX XXXX"
                        required
                        className="w-full px-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-xs font-medium text-gray-700 mb-1">Expiry (MM/YY)</label>
                        <input
                          type="text"
                          value={cardDetails.expiry}
                          onChange={(e) => setCardDetails({ ...cardDetails, expiry: e.target.value })}
                          placeholder="MM/YY"
                          maxLength={5}
                          required
                          className="w-full px-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-700 mb-1">CVV</label>
                        <input
                          type="password"
                          value={cardDetails.cvv}
                          onChange={(e) => setCardDetails({ ...cardDetails, cvv: e.target.value })}
                          placeholder="3 digits"
                          maxLength={4}
                          required
                          className="w-full px-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">Cardholder Name</label>
                      <input
                        type="text"
                        value={cardDetails.name}
                        onChange={(e) => setCardDetails({ ...cardDetails, name: e.target.value })}
                        placeholder="Full name on card"
                        required
                        className="w-full px-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">3D Secure Bank OTP</label>
                      <div className="flex space-x-2">
                        <input
                          type="text"
                          value={cardDetails.otp}
                          onChange={(e) => setCardDetails({ ...cardDetails, otp: e.target.value })}
                          placeholder="Enter 6-digit OTP"
                          maxLength={6}
                          required
                          className="w-full px-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <button
                          type="button"
                          onClick={handleRequestDemoOtp}
                          className="px-3 py-2 bg-blue-100 text-blue-700 text-xs font-semibold rounded-md hover:bg-blue-200 whitespace-nowrap"
                        >
                          Send OTP
                        </button>
                      </div>
                    </div>

                    <div className="flex space-x-2 pt-1">
                      <button
                        type="button"
                        onClick={handleSimulatePaymentFailure}
                        className="w-1/3 bg-red-50 text-red-700 border border-red-200 py-2 rounded-lg text-xs font-semibold hover:bg-red-100"
                      >
                        Simulate Fail
                      </button>
                      <button
                        type="submit"
                        disabled={isProcessing || createBookingMutation.isLoading}
                        className="w-2/3 bg-blue-600 text-white py-2 px-4 rounded-lg font-semibold hover:bg-blue-700 disabled:bg-gray-400"
                      >
                        {isProcessing || createBookingMutation.isLoading
                          ? 'Verifying OTP...'
                          : `Pay ₹${Math.round(paymentData.amount / 100)} Now`}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {step === 'confirmed' && (
              <div className="text-center space-y-4">
                <div className="bg-green-100 text-green-800 p-4 rounded-lg">
                  <h3 className="font-semibold">Booking Confirmed!</h3>
                  <p className="text-sm mt-1">You will be redirected to your profile shortly.</p>
                </div>
                <button
                  onClick={() => navigate('/profile')}
                  className="w-full bg-blue-600 text-white py-3 px-4 rounded-lg font-semibold hover:bg-blue-700 transition-colors"
                >
                  View My Bookings
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}