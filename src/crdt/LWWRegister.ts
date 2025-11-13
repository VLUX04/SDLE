import { ShoppingList, ListItem, Item } from '../types';

export class LWWRegister<T> {
  private value: T;
  private timestamp: number;
  private nodeId: string;

  constructor(initialValue: T, nodeId: string) {
    this.value = initialValue;
    this.timestamp = Date.now();
    this.nodeId = nodeId;
  }

  getValue(): T {
    return this.value;
  }

  setValue(newValue: T): void {
    this.value = newValue;
    this.timestamp = Date.now();
  }

  merge(other: LWWRegister<T>): void {
    if (other.timestamp > this.timestamp || 
        (other.timestamp === this.timestamp && other.nodeId > this.nodeId)) {
      this.value = other.value;
      this.timestamp = other.timestamp;
    }
  }

  getState(): { value: T; timestamp: number; nodeId: string } {
    return {
      value: this.value,
      timestamp: this.timestamp,
      nodeId: this.nodeId
    };
  }
}