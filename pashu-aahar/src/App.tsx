import { useState, useMemo, useEffect } from 'react';
import { 
  Calculator, 
  ChevronRight, 
  ChevronLeft, 
  RotateCcw, 
  TrendingDown, 
  BookOpen, 
  Info,
  Droplets,
  Tractor,
  Beef,
  CircleCheck,
  Zap,
  Sparkles
} from 'lucide-react';
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip as RechartsTooltip, 
  ResponsiveContainer, 
  Legend,
  Cell
} from 'recharts';
import { motion, AnimatePresence } from 'motion/react';
import { GoogleGenAI } from "@google/genai";

// --- Types & Constants ---

type Breed = 'Jersey' | 'HF (Holstein)' | 'Desi / Sahiwal' | 'Buffalo';

interface CattleProfile {
  breed: Breed;
  weight: number; // in kg
  milkYield: number; // in liters/day
  fatPercentage: number;
}

interface Ingredient {
  id: string;
  name: string;
  protein: number; // % CP
  energy: number; // % TDN
  costPerKg: number; // ₹
  unit: string;
}

const LOCAL_INGREDIENTS: Ingredient[] = [
  { id: 'maize', name: 'Maize (Makka)', protein: 9, energy: 80, costPerKg: 20, unit: 'kg' },
  { id: 'cottonseed', name: 'Cottonseed Cake', protein: 24, energy: 75, costPerKg: 35, unit: 'kg' },
  { id: 'wheat_bran', name: 'Wheat Bran (Chokar)', protein: 14, energy: 65, costPerKg: 22, unit: 'kg' },
  { id: 'soybean', name: 'Soybean Meal', protein: 45, energy: 80, costPerKg: 50, unit: 'kg' },
  { id: 'mustard_cake', name: 'Mustard Cake', protein: 35, energy: 70, costPerKg: 30, unit: 'kg' },
];

const BREED_DATA: Record<Breed, { baseMaintenanceTDN: number, baseMaintenanceCP: number }> = {
  'Jersey': { baseMaintenanceTDN: 3.2, baseMaintenanceCP: 0.45 },
  'HF (Holstein)': { baseMaintenanceTDN: 4.0, baseMaintenanceCP: 0.55 },
  'Desi / Sahiwal': { baseMaintenanceTDN: 3.0, baseMaintenanceCP: 0.40 },
  'Buffalo': { baseMaintenanceTDN: 4.5, baseMaintenanceCP: 0.60 },
};

const MARKET_FEED_COST_PER_KG = 45; // ₹

// --- Utils ---

const calculateBalancedFeed = (profile: CattleProfile) => {
  const { breed, milkYield, fatPercentage } = profile;
  const breedStats = BREED_DATA[breed];

  // Nutritional Requirements (Rough estimates based on ICAR standards)
  // Maintenance
  const maintTDN = breedStats.baseMaintenanceTDN;
  const maintCP = breedStats.baseMaintenanceCP;

  // Production: roughly 0.35kg TDN and 0.085kg CP per kg of 4% FCM (Fat Corrected Milk)
  // Simple formula: FCM = 0.4*milk + 15*fat_kg
  const milkRatio = (0.4 + 0.15 * fatPercentage);
  const prodTDN = milkYield * 0.35 * milkRatio;
  const prodCP = milkYield * 0.085 * milkRatio;

  const totalTDNReq = maintTDN + prodTDN;
  const totalCPReq = maintCP + prodCP;

  // Simplified Recipe Logic: 
  // We assume 1/3 of nutrition comes from roughage (not calculated here)
  // We need to provide the "Concentrate" part.
  // Rule of thumb: 1kg concentrate per 2.5kg milk + 1.5kg for maintenance/growth
  const concentrateTotalKg = (milkYield / 2.5) + 1.5;

  // Create a balanced mix using Maize (Energy) and Cottonseed/Soy (Protein)
  // This is a simplified heuristic balancer
  const proteinHeavy = 0.4; // 40% high protein ingredients
  const energyHeavy = 0.6; // 60% energy ingredients

  const recipe = [
    { name: 'Maize (Makka)', amount: concentrateTotalKg * 0.4, cost: concentrateTotalKg * 0.4 * 20 },
    { name: 'Cottonseed Cake', amount: concentrateTotalKg * 0.3, cost: concentrateTotalKg * 0.3 * 35 },
    { name: 'Wheat Bran', amount: concentrateTotalKg * 0.2, cost: concentrateTotalKg * 0.2 * 22 },
    { name: 'Soybean Meal', amount: concentrateTotalKg * 0.1, cost: concentrateTotalKg * 0.1 * 50 },
  ];

  const homeMadeTotalCost = recipe.reduce((acc, curr) => acc + curr.cost, 0);
  const marketTotalCost = concentrateTotalKg * MARKET_FEED_COST_PER_KG;

  return {
    recipe,
    totalKg: concentrateTotalKg,
    homeMadeTotalCost,
    marketTotalCost,
    savings: marketTotalCost - homeMadeTotalCost,
    totalTDN: totalTDNReq,
    totalCP: totalCPReq
  };
};

// --- Chat Component ---

interface Message {
  role: 'user' | 'model';
  text: string;
}

function ChatBot() {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([
    { role: 'model', text: "Namaste! I'm your Pashu-Aahar AI Assistant. Ask me anything about your cow's health, feed, or dairy farming." }
  ]);
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const scrollRef = useState<HTMLDivElement | null>(null)[0];

  const sendMessage = async () => {
    if (!input.trim() || isTyping) return;

    const userMsg = input.trim();
    setInput('');
    setMessages(prev => [...prev, { role: 'user', text: userMsg }]);
    setIsTyping(true);

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const chat = ai.chats.create({
        model: "gemini-3-flash-preview",
        config: {
          systemInstruction: "You are a professional Veterinary Doctor and Agriculture Expert specializing in Indian cattle (Jersey, HF, Sahiwal, Buffalo). Provide practical, low-cost advice for small-scale farmers. Keep answers concise, empathetic, and scientifically accurate. If asked about something unrelated to farming or animals, kindly redirect them to dairy farming topics but still answer briefly if it's a general question."
        }
      });

      // Include history context manually if needed, or use history param in create
      // For simplicity here, we'll just send the message. sendMessageStream handles history if we kept the chat object, 
      // but for statelessness between calls in this demo, we can just send.
      // Better yet, let's use the streaming API properly.
      
      const result = await chat.sendMessageStream({ message: userMsg });
      
      let currentResponse = "";
      setMessages(prev => [...prev, { role: 'model', text: "" }]);

      for await (const chunk of result) {
        currentResponse += chunk.text;
        setMessages(prev => {
          const updated = [...prev];
          updated[updated.length - 1] = { role: 'model', text: currentResponse };
          return updated;
        });
      }
    } catch (err) {
      console.error(err);
      setMessages(prev => [...prev, { role: 'model', text: "I'm having trouble connecting right now. Please try again later." }]);
    } finally {
      setIsTyping(false);
    }
  };

  return (
    <>
      <button 
        onClick={() => setIsOpen(true)}
        className="fixed bottom-24 right-6 w-14 h-14 bg-orange-600 text-white rounded-full shadow-2xl flex items-center justify-center hover:scale-110 active:scale-95 transition-all z-40"
        id="chat-toggle"
      >
        <Sparkles className="w-6 h-6" />
      </button>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 20 }}
            className="fixed bottom-6 right-6 w-[calc(100vw-48px)] sm:w-96 h-[500px] bg-white rounded-3xl shadow-2xl border border-gray-100 flex flex-col z-50 overflow-hidden"
            id="chat-window"
          >
            {/* Chat Header */}
            <div className="bg-[#1D1D1D] p-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 bg-orange-500 rounded-lg flex items-center justify-center">
                  <Sparkles className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h3 className="text-white font-bold text-sm">Pashu AI Assistant</h3>
                  <div className="flex items-center gap-1">
                    <div className="w-1.5 h-1.5 bg-green-500 rounded-full animate-pulse" />
                    <span className="text-[10px] text-gray-400 uppercase font-bold tracking-wider">Expert Online</span>
                  </div>
                </div>
              </div>
              <button 
                onClick={() => setIsOpen(false)}
                className="text-gray-400 hover:text-white transition-colors"
                id="close-chat"
              >
                <ChevronRight className="w-6 h-6 rotate-90" />
              </button>
            </div>

            {/* Chat Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-gray-50/50">
              {messages.map((msg, i) => (
                <div 
                  key={i} 
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div 
                    className={`max-w-[85%] p-3 rounded-2xl text-sm shadow-sm ${
                      msg.role === 'user' 
                        ? 'bg-orange-600 text-white rounded-tr-none' 
                        : 'bg-white text-gray-800 border border-gray-100 rounded-tl-none'
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              ))}
              {isTyping && (
                <div className="flex justify-start">
                  <div className="bg-white p-3 rounded-2xl rounded-tl-none border border-gray-100 shadow-sm">
                    <div className="flex gap-1">
                      <div className="w-1.5 h-1.5 bg-gray-300 rounded-full animate-bounce" />
                      <div className="w-1.5 h-1.5 bg-gray-300 rounded-full animate-bounce [animation-delay:0.2s]" />
                      <div className="w-1.5 h-1.5 bg-gray-300 rounded-full animate-bounce [animation-delay:0.4s]" />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Chat Input */}
            <div className="p-4 bg-white border-t border-gray-100">
              <div className="relative flex items-center">
                <input 
                  type="text" 
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && sendMessage()}
                  placeholder="Ask about cattle health, feed..."
                  className="w-full bg-gray-100 border-none rounded-2xl py-3 pl-4 pr-12 text-sm focus:ring-2 focus:ring-orange-500 transition-all"
                  id="chat-input"
                />
                <button 
                  onClick={sendMessage}
                  disabled={isTyping}
                  className={`absolute right-2 p-2 rounded-xl transition-all ${
                    input.trim() ? 'bg-orange-600 text-white' : 'bg-gray-200 text-gray-400'
                  }`}
                  id="send-msg-btn"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </div>
              <p className="text-[10px] text-gray-400 text-center mt-2">Powered by Pashu-Aahar AI • Expert Support</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

// --- Main App Component ---

export default function PashuAahar() {
  const [step, setStep] = useState(1);
  const [profile, setProfile] = useState<CattleProfile>({
    breed: 'Desi / Sahiwal',
    weight: 400,
    milkYield: 10,
    fatPercentage: 4.5
  });
  const [aiTip, setAiTip] = useState<string>("");
  const [isLoadingTip, setIsLoadingTip] = useState(false);

  const results = useMemo(() => calculateBalancedFeed(profile), [profile]);

  const nextStep = () => setStep(s => Math.min(s + 1, 3));
  const prevStep = () => setStep(s => Math.max(s - 1, 1));

  const fetchAiTip = async () => {
    setIsLoadingTip(true);
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const prompt = `You are a Veterinary Nutritionist. Cow Profile: Breed: ${profile.breed}, Yield: ${profile.milkYield}L/day, Fat: ${profile.fatPercentage}%. 
      They are switching to a home-made balanced feed using Maize, Cottonseed, and Wheat Bran. 
      Give 2 concise, practical veterinary tips for this farmer about fodder storage or hygiene in 30 words or less.`;
      
      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: prompt
      });
      setAiTip(response.text || "Keep fodder in a dry, elevated place to prevent mold.");
    } catch (err) {
      console.error(err);
      setAiTip("Ensure your cow always has access to clean drinking water (4-5 liters per liter of milk).");
    } finally {
      setIsLoadingTip(false);
    }
  };

  useEffect(() => {
    if (step === 3) fetchAiTip();
  }, [step]);

  const chartData = [
    { name: 'Home-made', cost: Math.round(results.homeMadeTotalCost) },
    { name: 'Market Feed', cost: Math.round(results.marketTotalCost) },
  ];

  return (
    <div className="min-h-screen bg-[#FDFCFB] text-[#1D1D1D] font-sans selection:bg-orange-100">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-[#FDFCFB]/80 backdrop-blur-md border-b border-gray-100">
        <div className="max-w-xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-10 h-10 bg-orange-500 rounded-xl flex items-center justify-center shadow-lg shadow-orange-200">
              <Beef className="text-white w-6 h-6" />
            </div>
            <h1 className="text-xl font-bold tracking-tight text-gray-900">Pashu-Aahar</h1>
          </div>
          {step > 1 && (
            <button 
              onClick={() => setStep(1)}
              className="p-2 hover:bg-gray-100 rounded-full transition-colors"
              id="reset-btn"
            >
              <RotateCcw className="w-5 h-5 text-gray-500" />
            </button>
          )}
        </div>
      </header>

      <main className="max-w-xl mx-auto px-6 pt-8 pb-24">
        {/* Progress Indicator */}
        <div className="flex gap-2 mb-8" id="progress-indicator">
          {[1, 2, 3].map((i) => (
            <div 
              key={i} 
              className={`h-1.5 flex-1 rounded-full transition-all duration-500 ${i <= step ? 'bg-orange-500' : 'bg-gray-100'}`}
            />
          ))}
        </div>

        <AnimatePresence mode="wait">
          {step === 1 && (
            <motion.div
              key="step1"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-8"
              id="cow-profile-form"
            >
              <div>
                <h2 className="text-3xl font-bold mb-2">Cow Profile</h2>
                <p className="text-gray-500">Enter your cow's specific details for an accurate recipe.</p>
              </div>

              <div className="space-y-6">
                {/* Breed Selection */}
                <div className="space-y-3">
                  <label className="text-sm font-semibold uppercase tracking-wider text-gray-400">Select Breed</label>
                  <div className="grid grid-cols-2 gap-3">
                    {(['Jersey', 'HF (Holstein)', 'Desi / Sahiwal', 'Buffalo'] as Breed[]).map((b) => (
                      <button
                        key={b}
                        onClick={() => setProfile({...profile, breed: b})}
                        className={`p-4 rounded-2xl border-2 transition-all text-left ${
                          profile.breed === b 
                            ? 'border-orange-500 bg-orange-50/50 text-orange-900' 
                            : 'border-gray-100 hover:border-orange-200 bg-white'
                        }`}
                        id={`breed-${b}`}
                      >
                        <span className="block font-bold">{b}</span>
                        <span className="text-xs opacity-60">High yield potential</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Milk Yield Slider */}
                <div className="space-y-4">
                  <div className="flex justify-between items-end">
                    <label className="text-sm font-semibold uppercase tracking-wider text-gray-400">Milk Yield (Liters/Day)</label>
                    <span className="text-4xl font-bold tabular-nums text-orange-600">{profile.milkYield}</span>
                  </div>
                  <input 
                    type="range" 
                    min="1" 
                    max="40" 
                    value={profile.milkYield}
                    onChange={(e) => setProfile({...profile, milkYield: parseInt(e.target.value)})}
                    className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-orange-500"
                    id="yield-slider"
                  />
                  <div className="flex justify-between text-xs text-gray-400 font-medium">
                    <span>1L</span>
                    <span>20L</span>
                    <span>40L</span>
                  </div>
                </div>

                 {/* Fat % */}
                 <div className="space-y-4">
                  <div className="flex justify-between items-end">
                    <label className="text-sm font-semibold uppercase tracking-wider text-gray-400">Fat Percentage (%)</label>
                    <span className="text-4xl font-bold tabular-nums text-orange-600">{profile.fatPercentage.toFixed(1)}%</span>
                  </div>
                  <input 
                    type="range" 
                    min="3" 
                    max="9" 
                    step="0.1"
                    value={profile.fatPercentage}
                    onChange={(e) => setProfile({...profile, fatPercentage: parseFloat(e.target.value)})}
                    className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-orange-500"
                    id="fat-slider"
                  />
                </div>
              </div>

              <button 
                onClick={nextStep}
                className="w-full bg-[#1D1D1D] text-white py-5 rounded-2xl font-bold text-lg flex items-center justify-center gap-2 hover:bg-black transition-all shadow-xl shadow-gray-200"
                id="next-btn-1"
              >
                Generate Recipe <ChevronRight className="w-5 h-5" />
              </button>
            </motion.div>
          )}

          {step === 2 && (
            <motion.div
              key="step2"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-8"
              id="recipe-results"
            >
              <div className="flex justify-between items-start">
                <div>
                  <h2 className="text-3xl font-bold mb-2">Balanced Recipe</h2>
                  <p className="text-gray-500">Optimized for {profile.breed} ({profile.milkYield}L/day)</p>
                </div>
                <div className="bg-green-100 text-green-700 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-widest flex items-center gap-1">
                  <Calculator className="w-3 h-3" /> Balanced
                </div>
              </div>

              <div className="grid gap-4" id="recipe-list">
                {results.recipe.map((item, idx) => (
                  <div key={idx} className="bg-white p-5 rounded-2xl border border-gray-100 flex items-center justify-between shadow-sm">
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 bg-gray-50 rounded-xl flex items-center justify-center">
                        {item.name.includes('Maize') ? <div className="text-2xl">🌽</div> : <div className="text-2xl">🌾</div>}
                      </div>
                      <div>
                        <h3 className="font-bold text-lg">{item.name}</h3>
                        <p className="text-sm text-gray-400">Nutrition base</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-2xl font-bold text-[#1D1D1D]">{item.amount.toFixed(2)} <span className="text-sm font-medium opacity-40">kg</span></div>
                      <div className="text-xs font-semibold text-gray-400">₹{Math.round(item.cost)}</div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="bg-orange-50 border border-orange-100 p-6 rounded-3xl relative overflow-hidden flex items-center justify-between">
                <div className="relative z-10">
                  <p className="text-orange-800 text-sm font-bold uppercase tracking-wider mb-1">Total Daily Concentrate</p>
                  <p className="text-4xl font-black text-orange-900">{results.totalKg.toFixed(1)} kg</p>
                </div>
                <div className="relative z-10 text-right">
                  <p className="text-orange-800 text-sm font-bold uppercase tracking-wider mb-1">Total Cost</p>
                  <p className="text-2xl font-black text-orange-900">₹{Math.round(results.homeMadeTotalCost)}</p>
                </div>
                <TrendingDown className="absolute -right-4 -bottom-4 w-32 h-32 text-orange-200/50" />
              </div>

              <div className="flex gap-4">
                 <button 
                  onClick={prevStep}
                  className="flex-1 bg-white border border-gray-200 text-gray-500 py-5 rounded-2xl font-bold text-lg flex items-center justify-center gap-2 hover:bg-gray-50 transition-all"
                  id="back-btn"
                >
                  <ChevronLeft className="w-5 h-5" /> Back
                </button>
                <button 
                  onClick={nextStep}
                  className="flex-[2] bg-[#1D1D1D] text-white py-5 rounded-2xl font-bold text-lg flex items-center justify-center gap-2 hover:bg-black transition-all shadow-xl shadow-gray-200"
                  id="next-btn-2"
                >
                  View Cost Savings <ChevronRight className="w-5 h-5" />
                </button>
              </div>
            </motion.div>
          )}

          {step === 3 && (
            <motion.div
              key="step3"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-8"
              id="savings-dashboard"
            >
              <div>
                <h2 className="text-3xl font-bold mb-2">Cost Savings</h2>
                <p className="text-gray-500">Home-made feed vs. Industrial branded feed.</p>
              </div>

              <div className="h-64 w-full bg-white p-4 rounded-3xl border border-gray-100 shadow-sm" id="cost-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 20, right: 30, left: 0, bottom: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill: '#9CA3AF', fontSize: 12}} />
                    <YAxis hide />
                    <RechartsTooltip cursor={{fill: '#F9FAFB'}} contentStyle={{ borderRadius: '16px', border: 'none', boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)' }} />
                    <Bar dataKey="cost" radius={[12, 12, 12, 12]} barSize={50}>
                      {chartData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={index === 0 ? '#F97316' : '#E5E7EB'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="bg-white border border-gray-100 p-5 rounded-3xl shadow-sm">
                  <p className="text-gray-400 text-xs font-bold uppercase mb-1">Monthly Savings</p>
                  <p className="text-2xl font-black text-green-600">₹{Math.round(results.savings * 30)}</p>
                  <p className="text-[10px] text-gray-400 mt-1">Based on current yield</p>
                </div>
                <div className="bg-white border border-gray-100 p-5 rounded-3xl shadow-sm">
                  <p className="text-gray-400 text-xs font-bold uppercase mb-1">Profit Boost</p>
                  <p className="text-2xl font-black text-[#1D1D1D]">+{Math.round((results.savings / results.marketTotalCost) * 100)}%</p>
                  <p className="text-[10px] text-gray-400 mt-1">Higher dairy margins</p>
                </div>
              </div>

              {/* Veterinary Tips Section */}
              <div className="space-y-4" id="ai-tips">
                <div className="flex items-center gap-2 text-orange-600 font-bold">
                  <Sparkles className="w-5 h-5" />
                  <span className="uppercase tracking-widest text-xs">Veterinary Advice</span>
                </div>
                <div className="bg-[#1D1D1D] text-white p-6 rounded-[32px] relative overflow-hidden">
                  <div className="relative z-10">
                    {isLoadingTip ? (
                      <div className="flex items-center gap-3 animate-pulse">
                        <div className="w-2 h-2 bg-white rounded-full" />
                        <div className="w-2 h-2 bg-white rounded-full" />
                        <div className="w-2 h-2 bg-white rounded-full" />
                      </div>
                    ) : (
                      <p className="leading-relaxed text-gray-300 italic">
                        "{aiTip}"
                      </p>
                    )}
                  </div>
                  <div className="absolute right-0 bottom-0 opacity-10 scale-150 rotate-12">
                    <BookOpen className="w-32 h-32" />
                  </div>
                </div>
              </div>

              {/* Success Tips Grid */}
              <div className="grid grid-cols-3 gap-3">
                <div className="flex flex-col items-center gap-2 p-3 bg-blue-50 rounded-2xl">
                  <Droplets className="w-6 h-6 text-blue-500" />
                  <span className="text-[10px] font-bold text-center uppercase tracking-tighter">Clean Water</span>
                </div>
                <div className="flex flex-col items-center gap-2 p-3 bg-amber-50 rounded-2xl">
                  <Tractor className="w-6 h-6 text-amber-500" />
                  <span className="text-[10px] font-bold text-center uppercase tracking-tighter">Fodder Prep</span>
                </div>
                <div className="flex flex-col items-center gap-2 p-3 bg-purple-50 rounded-2xl">
                  <CircleCheck className="w-6 h-6 text-purple-500" />
                  <span className="text-[10px] font-bold text-center uppercase tracking-tighter">Hygiene</span>
                </div>
              </div>

              <button 
                onClick={() => setStep(1)}
                className="w-full bg-orange-600 text-white py-5 rounded-2xl font-bold text-lg flex items-center justify-center gap-2 hover:bg-orange-700 transition-all shadow-xl shadow-orange-100"
                id="recalc-btn"
              >
                <RotateCcw className="w-5 h-5" /> New Estimation
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Floating Action Button for Help (Mobile feel) */}
      <div className="fixed bottom-6 right-6 z-50">
        <button className="w-14 h-14 bg-[#1D1D1D] text-white rounded-full shadow-2xl flex items-center justify-center hover:scale-110 active:scale-95 transition-all">
          <Info className="w-6 h-6" />
        </button>
      </div>

      <ChatBot />
    </div>
  );
}
