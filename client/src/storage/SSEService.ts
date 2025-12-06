/**
 * SSE Service - Handles real-time updates from server via Server-Sent Events
 */

const API_BASE = '/api';

export type SSEListener = (event: string, data: any) => void;

class SSEService {
  private eventSource: EventSource | null = null;
  private listeners: Set<SSEListener> = new Set();
  private reconnectAttempts = 0;
  private reconnectDelay = 5000; 
  private healthCheckInterval: ReturnType<typeof setInterval> | null = null;
  private healthCheckDelay = 5000;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Connect to SSE endpoint
   */
  connect(): void {
    if (this.eventSource) return; // Already connected

    try {
      this.eventSource = new EventSource(`${API_BASE}/events`);

      this.eventSource.onopen = () => {
        console.log('🌐 Real-time updates connected');
        this.reconnectAttempts = 0;
        // Clear any pending reconnection timer
        if (this.reconnectTimer) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
        this.startHealthCheck();
        // Notify listeners that SSE is connected (for auto-sync)
        this.notifyListeners('sse-connected', null);
      };

      // Listen for all event types with error handling
      this.eventSource.addEventListener('list-created', (e) => {
        try {
          const data = JSON.parse((e as MessageEvent).data);
          this.notifyListeners('list-created', data);
        } catch (error) {
          console.error('Error parsing list-created event:', error);
        }
      });

      this.eventSource.addEventListener('list-deleted', (e) => {
        try {
          const data = JSON.parse((e as MessageEvent).data);
          this.notifyListeners('list-deleted', data);
        } catch (error) {
          console.error('Error parsing list-deleted event:', error);
        }
      });

      this.eventSource.addEventListener('item-added', (e) => {
        try {
          const data = JSON.parse((e as MessageEvent).data);
          this.notifyListeners('item-added', data);
        } catch (error) {
          console.error('Error parsing item-added event:', error);
        }
      });

      this.eventSource.addEventListener('item-removed', (e) => {
        try {
          const data = JSON.parse((e as MessageEvent).data);
          this.notifyListeners('item-removed', data);
        } catch (error) {
          console.error('Error parsing item-removed event:', error);
        }
      });

      this.eventSource.addEventListener('item-toggled', (e) => {
        try {
          const data = JSON.parse((e as MessageEvent).data);
          this.notifyListeners('item-toggled', data);
        } catch (error) {
          console.error('Error parsing item-toggled event:', error);
        }
      });

      this.eventSource.addEventListener('item-updated', (e) => {
        try {
          const data = JSON.parse((e as MessageEvent).data);
          this.notifyListeners('item-updated', data);
        } catch (error) {
          console.error('Error parsing item-updated event:', error);
        }
      });

      this.eventSource.addEventListener('item-quantity-updated', (e) => {
        try {
          const data = JSON.parse((e as MessageEvent).data);
          this.notifyListeners('item-quantity-updated', data);
        } catch (error) {
          console.error('Error parsing item-quantity-updated event:', error);
        }
      });

      this.eventSource.onerror = () => {
        // Connection lost, will reconnect automatically
        this.disconnect();
        this.attemptReconnect();
      };
    } catch (error) {
      console.error('❌ Failed to connect SSE:', error);
      this.attemptReconnect();
    }
  }

  /**
   * Disconnect from SSE
   */
  disconnect(): void {
    this.stopHealthCheck();
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
      // Only notify if this is the first disconnection (not during rapid reconnection attempts)
      if (!this.reconnectTimer) {
        this.notifyListeners('sse-disconnected', null);
      }
    }
  }

  /**
   * Attempt to reconnect with fixed 5-second interval
   */
  private attemptReconnect(): void {
    // Prevent duplicate reconnection attempts
    if (this.reconnectTimer) return;
    
    this.reconnectAttempts++;
    // Only log on first attempt and every 5th attempt to reduce noise
    if (this.reconnectAttempts === 1 || this.reconnectAttempts % 5 === 0) {
      console.log(`🔄 Reconnecting to server... (attempt ${this.reconnectAttempts})`);
    }

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, this.reconnectDelay);
  }

  /**
   * Start periodic health check to detect server offline
   */
  private startHealthCheck(): void {
    this.stopHealthCheck();
    this.healthCheckInterval = setInterval(async () => {
      try {
        const response = await fetch(`${API_BASE}/health`, { method: 'GET', signal: AbortSignal.timeout(3000) });
        if (!response.ok) {
          console.log('📴 Server connection lost');
          this.disconnect();
          this.attemptReconnect();
        }
      } catch (error) {
        console.log('📴 Server connection lost');
        this.disconnect();
        this.attemptReconnect();
      }
    }, this.healthCheckDelay);
  }

  /**
   * Stop the health check interval
   */
  private stopHealthCheck(): void {
    if (this.healthCheckInterval) {
      clearInterval(this.healthCheckInterval);
      this.healthCheckInterval = null;
    }
  }

  /**
   * Add a listener for SSE events
   */
  addListener(listener: SSEListener): void {
    this.listeners.add(listener);
  }

  /**
   * Remove a listener
   */
  removeListener(listener: SSEListener): void {
    this.listeners.delete(listener);
  }

  /**
   * Notify all listeners of an event
   */
  private notifyListeners(event: string, data: any): void {
    this.listeners.forEach((listener) => {
      try {
        listener(event, data);
      } catch (error) {
        console.error('Error in SSE listener:', error);
      }
    });
  }

  /**
   * Check if connected
   */
  isConnected(): boolean {
    return this.eventSource !== null && this.eventSource.readyState === EventSource.OPEN;
  }

  /**
   * Reset reconnection counter (called when sync succeeds)
   */
  resetReconnectAttempts(): void {
    this.reconnectAttempts = 0;
  }
}

export const sseService = new SSEService();
