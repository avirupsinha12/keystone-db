type Key = number;

interface Entry<V> {
  key: Key;
  value: V;
}

class BTreeNode<V> {
  readonly keys: Key[] = [];
  readonly values: V[] = [];
  readonly children: BTreeNode<V>[] = [];

  constructor(public leaf: boolean) {}

  get keyCount(): number {
    return this.keys.length;
  }
}

export class BTree<V> {
  private root: BTreeNode<V>;

  constructor(private readonly minDegree = 2) {
    if (!Number.isInteger(minDegree) || minDegree < 2) {
      throw new Error("BTree minDegree must be an integer >= 2");
    }

    this.root = new BTreeNode<V>(true);
  }

  search(key: Key): V | undefined {
    return this.searchNode(this.root, key);
  }

  insert(key: Key, value: V): void {
    if (!Number.isFinite(key)) {
      throw new Error("BTree only supports finite numeric keys");
    }

    const existing = this.searchAndReplace(this.root, key, value);
    if (existing) {
      return;
    }

    if (this.root.keyCount === this.maxKeysPerNode()) {
      const newRoot = new BTreeNode<V>(false);
      newRoot.children.push(this.root);
      this.splitChild(newRoot, 0);
      this.root = newRoot;
    }

    this.insertNonFull(this.root, key, value);
  }

  delete(key: Key): void {
    this.deleteInternal(this.root, key);

    if (!this.root.leaf && this.root.keyCount === 0) {
      const nextRoot = this.root.children[0];
      if (!nextRoot) {
        throw new Error("BTree internal error: expected child for empty root");
      }
      this.root = nextRoot;
    }
  }

  toSortedArray(): Array<Entry<V>> {
    const out: Array<Entry<V>> = [];
    this.inOrder(this.root, out);
    return out;
  }

  private maxKeysPerNode(): number {
    return 2 * this.minDegree - 1;
  }

  private minKeysPerNode(): number {
    return this.minDegree - 1;
  }

  private searchNode(node: BTreeNode<V>, key: Key): V | undefined {
    let index = 0;
    while (index < node.keyCount && key > node.keys[index]!) {
      index += 1;
    }

    if (index < node.keyCount && node.keys[index] === key) {
      return node.values[index];
    }

    if (node.leaf) {
      return undefined;
    }

    const child = node.children[index];
    if (!child) {
      throw new Error("BTree internal error: missing child during search");
    }
    return this.searchNode(child, key);
  }

  private searchAndReplace(node: BTreeNode<V>, key: Key, value: V): boolean {
    let index = 0;
    while (index < node.keyCount && key > node.keys[index]!) {
      index += 1;
    }

    if (index < node.keyCount && node.keys[index] === key) {
      node.values[index] = value;
      return true;
    }

    if (node.leaf) {
      return false;
    }

    const child = node.children[index];
    if (!child) {
      throw new Error("BTree internal error: missing child during replace");
    }

    return this.searchAndReplace(child, key, value);
  }

  private splitChild(parent: BTreeNode<V>, index: number): void {
    const fullChild = parent.children[index];
    if (!fullChild) {
      throw new Error("BTree internal error: split child missing");
    }

    const sibling = new BTreeNode<V>(fullChild.leaf);
    const splitIndex = this.minDegree - 1;

    const medianKey = fullChild.keys[splitIndex];
    const medianValue = fullChild.values[splitIndex];

    if (medianKey === undefined || medianValue === undefined) {
      throw new Error("BTree internal error: split median missing");
    }

    sibling.keys.push(...fullChild.keys.splice(this.minDegree));
    sibling.values.push(...fullChild.values.splice(this.minDegree));

    if (!fullChild.leaf) {
      sibling.children.push(...fullChild.children.splice(this.minDegree));
    }

    fullChild.keys.splice(splitIndex, 1);
    fullChild.values.splice(splitIndex, 1);

    parent.children.splice(index + 1, 0, sibling);
    parent.keys.splice(index, 0, medianKey);
    parent.values.splice(index, 0, medianValue);
  }

  private insertNonFull(node: BTreeNode<V>, key: Key, value: V): void {
    let index = node.keyCount - 1;

    if (node.leaf) {
      while (index >= 0 && key < node.keys[index]!) {
        index -= 1;
      }
      node.keys.splice(index + 1, 0, key);
      node.values.splice(index + 1, 0, value);
      return;
    }

    while (index >= 0 && key < node.keys[index]!) {
      index -= 1;
    }

    let childIndex = index + 1;
    let child = node.children[childIndex];
    if (!child) {
      throw new Error("BTree internal error: child missing during insert");
    }

    if (child.keyCount === this.maxKeysPerNode()) {
      this.splitChild(node, childIndex);

      if (key > node.keys[childIndex]!) {
        childIndex += 1;
      }

      child = node.children[childIndex];
      if (!child) {
        throw new Error("BTree internal error: child missing after split");
      }
    }

    this.insertNonFull(child, key, value);
  }

  private deleteInternal(node: BTreeNode<V>, key: Key): void {
    const index = this.findKey(node, key);

    if (index < node.keyCount && node.keys[index] === key) {
      if (node.leaf) {
        node.keys.splice(index, 1);
        node.values.splice(index, 1);
        return;
      }

      this.deleteFromInternalNode(node, index);
      return;
    }

    if (node.leaf) {
      return;
    }

    let childIndex = index;
    let child = node.children[childIndex];
    if (!child) {
      throw new Error("BTree internal error: missing child during delete");
    }

    if (child.keyCount === this.minKeysPerNode()) {
      this.fillChild(node, childIndex);

      if (childIndex > node.keyCount) {
        childIndex -= 1;
      }

      child = node.children[childIndex];
      if (!child) {
        throw new Error("BTree internal error: missing child after fill");
      }
    }

    this.deleteInternal(child, key);
  }

  private deleteFromInternalNode(node: BTreeNode<V>, index: number): void {
    const key = node.keys[index];
    if (key === undefined) {
      throw new Error("BTree internal error: missing key in internal delete");
    }

    const leftChild = node.children[index];
    const rightChild = node.children[index + 1];

    if (!leftChild || !rightChild) {
      throw new Error("BTree internal error: missing child in internal delete");
    }

    if (leftChild.keyCount >= this.minDegree) {
      const predecessor = this.getPredecessor(leftChild);
      node.keys[index] = predecessor.key;
      node.values[index] = predecessor.value;
      this.deleteInternal(leftChild, predecessor.key);
      return;
    }

    if (rightChild.keyCount >= this.minDegree) {
      const successor = this.getSuccessor(rightChild);
      node.keys[index] = successor.key;
      node.values[index] = successor.value;
      this.deleteInternal(rightChild, successor.key);
      return;
    }

    this.mergeChildren(node, index);
    const merged = node.children[index];
    if (!merged) {
      throw new Error("BTree internal error: merged child missing");
    }
    this.deleteInternal(merged, key);
  }

  private getPredecessor(node: BTreeNode<V>): Entry<V> {
    let current = node;
    while (!current.leaf) {
      const lastChild = current.children[current.keyCount];
      if (!lastChild) {
        throw new Error("BTree internal error: predecessor child missing");
      }
      current = lastChild;
    }

    const lastIndex = current.keyCount - 1;
    const key = current.keys[lastIndex];
    const value = current.values[lastIndex];
    if (key === undefined || value === undefined) {
      throw new Error("BTree internal error: predecessor entry missing");
    }

    return { key, value };
  }

  private getSuccessor(node: BTreeNode<V>): Entry<V> {
    let current = node;
    while (!current.leaf) {
      const firstChild = current.children[0];
      if (!firstChild) {
        throw new Error("BTree internal error: successor child missing");
      }
      current = firstChild;
    }

    const key = current.keys[0];
    const value = current.values[0];
    if (key === undefined || value === undefined) {
      throw new Error("BTree internal error: successor entry missing");
    }

    return { key, value };
  }

  private fillChild(node: BTreeNode<V>, index: number): void {
    const child = node.children[index];
    if (!child) {
      throw new Error("BTree internal error: child missing for fill");
    }

    const leftSibling = index > 0 ? node.children[index - 1] : undefined;
    const rightSibling = index < node.keyCount ? node.children[index + 1] : undefined;

    if (leftSibling && leftSibling.keyCount >= this.minDegree) {
      this.borrowFromPrevious(node, index);
      return;
    }

    if (rightSibling && rightSibling.keyCount >= this.minDegree) {
      this.borrowFromNext(node, index);
      return;
    }

    if (index < node.keyCount) {
      this.mergeChildren(node, index);
    } else {
      this.mergeChildren(node, index - 1);
    }
  }

  private borrowFromPrevious(node: BTreeNode<V>, index: number): void {
    const child = node.children[index];
    const leftSibling = node.children[index - 1];

    if (!child || !leftSibling) {
      throw new Error("BTree internal error: borrow previous nodes missing");
    }

    child.keys.unshift(node.keys[index - 1]!);
    child.values.unshift(node.values[index - 1]!);

    if (!leftSibling.leaf) {
      const movedChild = leftSibling.children.pop();
      if (!movedChild) {
        throw new Error("BTree internal error: previous sibling child missing");
      }
      child.children.unshift(movedChild);
    }

    const borrowedKey = leftSibling.keys.pop();
    const borrowedValue = leftSibling.values.pop();
    if (borrowedKey === undefined || borrowedValue === undefined) {
      throw new Error("BTree internal error: previous sibling key missing");
    }

    node.keys[index - 1] = borrowedKey;
    node.values[index - 1] = borrowedValue;
  }

  private borrowFromNext(node: BTreeNode<V>, index: number): void {
    const child = node.children[index];
    const rightSibling = node.children[index + 1];

    if (!child || !rightSibling) {
      throw new Error("BTree internal error: borrow next nodes missing");
    }

    child.keys.push(node.keys[index]!);
    child.values.push(node.values[index]!);

    if (!rightSibling.leaf) {
      const movedChild = rightSibling.children.shift();
      if (!movedChild) {
        throw new Error("BTree internal error: next sibling child missing");
      }
      child.children.push(movedChild);
    }

    const borrowedKey = rightSibling.keys.shift();
    const borrowedValue = rightSibling.values.shift();
    if (borrowedKey === undefined || borrowedValue === undefined) {
      throw new Error("BTree internal error: next sibling key missing");
    }

    node.keys[index] = borrowedKey;
    node.values[index] = borrowedValue;
  }

  private mergeChildren(node: BTreeNode<V>, index: number): void {
    const child = node.children[index];
    const sibling = node.children[index + 1];
    const separatorKey = node.keys[index];
    const separatorValue = node.values[index];

    if (!child || !sibling || separatorKey === undefined || separatorValue === undefined) {
      throw new Error("BTree internal error: invalid merge state");
    }

    child.keys.push(separatorKey, ...sibling.keys);
    child.values.push(separatorValue, ...sibling.values);

    if (!child.leaf) {
      child.children.push(...sibling.children);
    }

    node.keys.splice(index, 1);
    node.values.splice(index, 1);
    node.children.splice(index + 1, 1);
  }

  private findKey(node: BTreeNode<V>, key: Key): number {
    let index = 0;
    while (index < node.keyCount && node.keys[index]! < key) {
      index += 1;
    }
    return index;
  }

  private inOrder(node: BTreeNode<V>, out: Array<Entry<V>>): void {
    for (let i = 0; i < node.keyCount; i += 1) {
      if (!node.leaf) {
        const leftChild = node.children[i];
        if (!leftChild) {
          throw new Error("BTree internal error: missing child during traversal");
        }
        this.inOrder(leftChild, out);
      }

      const key = node.keys[i];
      const value = node.values[i];
      if (key === undefined || value === undefined) {
        throw new Error("BTree internal error: traversal key/value missing");
      }
      out.push({ key, value });
    }

    if (!node.leaf) {
      const rightmost = node.children[node.keyCount];
      if (!rightmost) {
        throw new Error("BTree internal error: missing rightmost child");
      }
      this.inOrder(rightmost, out);
    }
  }
}
