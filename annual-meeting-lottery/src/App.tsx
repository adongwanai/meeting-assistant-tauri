import { useState } from 'react';
import type { AppState, Participant, Prize, Winner } from './types';
import { LotteryConfig } from './components/LotteryConfig';
import { LotteryStage } from './components/LotteryStage';
import { LotteryResults } from './components/LotteryResults';

function App() {
  const [appState, setAppState] = useState<AppState>('config');
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [prizes, setPrizes] = useState<Prize[]>([
    { id: '1', name: 'Third Prize (AirPods)', count: 3 },
    { id: '2', name: 'Second Prize (iPad)', count: 2 },
    { id: '3', name: 'Grand Prize (MacBook Pro)', count: 1 }
  ]);
  const [allWinners, setAllWinners] = useState<Winner[]>([]);

  // Logic to track which prize is currently being drawn
  const [currentPrizeIndex, setCurrentPrizeIndex] = useState(0);

  const remainingParticipants = participants.filter(
    p => !allWinners.some(w => w.participant.id === p.id)
  );

  const handleStart = () => {
    setAllWinners([]);
    setCurrentPrizeIndex(0);
    setAppState('drawing');
  };

  const handleDrawComplete = (newWinners: Winner[]) => {
    setAllWinners(prev => [...prev, ...newWinners]);

    // Move to next prize or results
    if (currentPrizeIndex < prizes.length - 1) {
      setCurrentPrizeIndex(prev => prev + 1);
    } else {
      setAppState('results');
    }
  };

  const handleSkip = () => {
    if (currentPrizeIndex < prizes.length - 1) {
      setCurrentPrizeIndex(prev => prev + 1);
    } else {
      setAppState('results');
    }
  };

  const handleReset = () => {
    setAppState('config');
    setAllWinners([]);
    setCurrentPrizeIndex(0);
  };

  return (
    <div className="h-screen w-full bg-[--bg-dark] text-[--text-light] flex flex-col">
      <main className="flex-1 overflow-hidden relative">
        {/* Background Elements could go here */}

        {appState === 'config' && (
          <LotteryConfig
            participants={participants}
            setParticipants={setParticipants}
            prizes={prizes}
            setPrizes={setPrizes}
            onStart={handleStart}
          />
        )}

        {appState === 'drawing' && prizes[currentPrizeIndex] && (
          <LotteryStage
            participants={remainingParticipants}
            currentPrize={prizes[currentPrizeIndex]}
            onDrawComplete={handleDrawComplete}
            onSkip={handleSkip}
          />
        )}

        {appState === 'results' && (
          <LotteryResults
            winners={allWinners}
            prizes={prizes}
            onReset={handleReset}
          />
        )}
      </main>

      <footer className="p-4 text-center text-[--text-dim] text-sm hidden">
        Annual Meeting Lottery System
      </footer>
    </div>
  );
}

export default App;
