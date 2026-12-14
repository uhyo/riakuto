// Retaining either base class also installs the class renderer.
import './external-classes.js'

export const Component: any = function (this: any, props: any, context: any) {
  this.props = props
  this.context = context
  this.refs = {}
}
Component.prototype.isReactComponent = {}
Component.prototype.setState = function (update: any, callback?: () => void) {
  const dispatch = this._d
  // Called from the constructor, or the instance is another renderer's (react-reconciler, which a library can bring):
  // that one gives it an `updater`, as React does.
  if (!dispatch) return this.updater?.enqueueSetState(this, update, callback, 'setState')
  if (callback) this._cb.push(callback)
  dispatch(update)
  const reset = this._r
  if (reset) {
    // This instance is a boundary that caught an error: a state change retries its content.
    this._r = null
    this._rs = true
    reset()
  }
}
Component.prototype.forceUpdate = function (callback?: () => void) {
  if (!this._f) return this.updater?.enqueueForceUpdate(this, callback, 'forceUpdate')
  if (callback) this._cb.push(callback)
  this._f()
}

export const PureComponent: any = function (this: any, props: any, context: any) {
  Component.call(this, props, context)
}
PureComponent.prototype = Object.create(Component.prototype)
PureComponent.prototype.constructor = PureComponent
PureComponent.prototype.isPureReactComponent = true
