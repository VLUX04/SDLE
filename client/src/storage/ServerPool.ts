/**
 * Server Pool - Manages load balancing across multiple cloud servers
 */

class ServerPool {
  private servers: string[] = [
    'http://localhost:5000',
    'http://localhost:5001',
    'http://localhost:5002',
    'http://localhost:5003',
    'http://localhost:5004',
  ];
  
  private currentIndex: number = 0;
  private failedServers: Set<string> = new Set();
  private healthCheckInterval: number = 10000; // 10 seconds
  private healthCheckTimer?: NodeJS.Timeout;

  constructor() {
    this.startHealthChecks();
  }

  /**
   * Get the next available server (round-robin)
   */
  getNextServer(): string {
    // Filter out failed servers
    const availableServers = this.servers.filter(s => !this.failedServers.has(s));
    
    if (availableServers.length === 0) {
      // All servers failed, try the original list (maybe they recovered)
      this.failedServers.clear();
      return this.servers[0];
    }

    // Round-robin through available servers
    const server = availableServers[this.currentIndex % availableServers.length];
    this.currentIndex = (this.currentIndex + 1) % availableServers.length;
    
    return server;
  }

  /**
   * Get a random server (for SSE connections)
   */
  getRandomServer(): string {
    const availableServers = this.servers.filter(s => !this.failedServers.has(s));
    
    if (availableServers.length === 0) {
      this.failedServers.clear();
      return this.servers[0];
    }

    const randomIndex = Math.floor(Math.random() * availableServers.length);
    return availableServers[randomIndex];
  }

  /**
   * Mark a server as failed
   */
  markServerFailed(server: string): void {
    if (!this.failedServers.has(server)) {
      this.failedServers.add(server);
      console.warn(`⚠️ Server ${server} marked as failed`);
    }
  }

  /**
   * Mark a server as healthy
   */
  markServerHealthy(server: string): void {
    if (this.failedServers.has(server)) {
      this.failedServers.delete(server);
      console.log(`✅ Server ${server} recovered`);
    }
  }

  /**
   * Periodic health checks for failed servers
   */
  private startHealthChecks(): void {
    this.healthCheckTimer = setInterval(async () => {
      for (const server of this.failedServers) {
        try {
          const response = await fetch(`${server}/api/health`, {
            method: 'GET',
            signal: AbortSignal.timeout(3000),
          });
          
          if (response.ok) {
            this.markServerHealthy(server);
          }
        } catch {
          // Still failed, keep in failed set
        }
      }
    }, this.healthCheckInterval);
  }

  /**
   * Stop health checks (cleanup)
   */
  stop(): void {
    if (this.healthCheckTimer) {
      clearInterval(this.healthCheckTimer);
    }
  }

  /**
   * Get all servers (for debugging)
   */
  getAllServers(): string[] {
    return this.servers;
  }

  /**
   * Get health status
   */
  getHealthStatus(): { total: number; healthy: number; failed: number } {
    return {
      total: this.servers.length,
      healthy: this.servers.length - this.failedServers.size,
      failed: this.failedServers.size,
    };
  }
}

export const serverPool = new ServerPool();
