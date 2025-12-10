/**
 * Server Status Component - Shows which servers are healthy/failed
 */

import { useState, useEffect } from 'react';
import { serverPool } from '../storage/ServerPool';

export function ServerStatus() {
  const [status, setStatus] = useState({ total: 5, healthy: 5, failed: 0 });

  useEffect(() => {
    const interval = setInterval(() => {
      setStatus(serverPool.getHealthStatus());
    }, 2000);

    return () => clearInterval(interval);
  }, []);

  return (
    <div className="fixed bottom-4 right-4 bg-white/90 backdrop-blur-sm rounded-lg shadow-lg p-3 text-sm border border-gray-200">
      <div className="font-semibold text-gray-700 mb-1">Server Pool</div>
      <div className="flex items-center gap-2">
        <div className="flex items-center gap-1">
          <div className="w-2 h-2 rounded-full bg-green-500"></div>
          <span className="text-gray-600">{status.healthy} healthy</span>
        </div>
        {status.failed > 0 && (
          <div className="flex items-center gap-1">
            <div className="w-2 h-2 rounded-full bg-red-500"></div>
            <span className="text-gray-600">{status.failed} failed</span>
          </div>
        )}
      </div>
      <div className="text-xs text-gray-500 mt-1">
        Load balancing across {status.total} nodes
      </div>
    </div>
  );
}
