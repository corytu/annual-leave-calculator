import { Component } from 'react'
import RecoveryScreen from './RecoveryScreen.jsx'

export default class ErrorBoundary extends Component {
  state = { hasError: false }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  retry = () => {
    // Remount App so its state initializers read the latest local data.
    this.setState({ hasError: false })
  }

  render() {
    if (!this.state.hasError) return this.props.children

    return (
      <RecoveryScreen
        title="特休計算機無法顯示"
        primaryLabel="重試"
        onPrimary={this.retry}
        onCleared={this.retry}
      >
        <p>請先重試，這不會清除資料。若仍無法顯示，請先下載備份，再考慮清除資料。</p>
      </RecoveryScreen>
    )
  }
}
