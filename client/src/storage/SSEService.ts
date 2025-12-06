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

  /**
   * Connect to SSE endpoint
   */
  connect(): void {
    if (this.eventSource) return; // Already connected

    try {
      this.eventSource = new EventSource(`${API_BASE}/events`);

      this.eventSource.onopen = () => {
        console.log('✅ SSE connected');
        this.reconnectAttempts = 0;
        this.startHealthCheck();
        // Notify listeners that SSE is connected (for auto-sync)
        this.notifyListeners('sse-connected', null);
      };

      // Listen for all event types
      this.eventSource.addEventListener('list-created', (e) => {
        const data = JSON.parse((e as MessageEvent).data);
        this.notifyListeners('list-created', data);
      });

      this.eventSource.addEventListener('list-deleted', (e) => {
        const data = JSON.parse((e as MessageEvent).data);
        this.notifyListeners('list-deleted', data);
      });

      this.eventSource.addEventListener('item-added', (e) => {
        const data = JSON.parse((e as MessageEvent).data);
        this.notifyListeners('item-added', data);
      });

      this.eventSource.addEventListener('item-removed', (e) => {
        const data = JSON.parse((e as MessageEvent).data);
        this.notifyListeners('item-removed', data);
      });

      this.eventSource.addEventListener('item-toggled', (e) => {
        const data = JSON.parse((e as MessageEvent).data);
        this.notifyListeners('item-toggled', data);
      });

      this.eventSource.addEventListener('item-updated', (e) => {
        const data = JSON.parse((e as MessageEvent).data);
        this.notifyListeners('item-updated', data);
      });

      this.eventSource.addEventListener('item-quantity-updated', (e) => {
        const data = JSON.parse((e as MessageEvent).data);
        this.notifyListeners('item-quantity-updated', data);
      });

      this.eventSource.onerror = () => {
        console.log('📴 SSE connection error, attempting reconnect');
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
    }
  }

  /**
   * Attempt to reconnect with fixed 10-second interval
   */
  private attemptReconnect(): void {
    this.reconnectAttempts++;
    console.log(`🔄 SSE: Reconnecting in ${Math.round(this.reconnectDelay / 1000)}s (attempt ${this.reconnectAttempts})`);

    setTimeout(() => {
      this.connect();
    }, this.reconnectDelay);
  }

  /**
   * Start periodic health check to detect server offline
   * This is the definitive offline detection mechanism
   */
  private startHealthCheck(): void {
    this.stopHealthCheck();
    this.healthCheckInterval = setInterval(async () => {
      try {
        const response = await fetch(`${API_BASE}/health`, { method: 'GET', signal: AbortSignal.timeout(3000) });
        if (!response.ok) {
          console.log('📴 Server offline (health check failed)');
          this.disconnect();
          this.attemptReconnect();
        }
      } catch (error) {
        console.log('📴 Server offline (health check timeout/unreachable)');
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
