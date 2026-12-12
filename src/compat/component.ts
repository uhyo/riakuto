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
  if (!dispatch) return // called from the constructor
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
  if (!this._f) return
  if (callback) this._cb.push(callback)
  this._f()
}

export const PureComponent: any = function (this: any, props: any, context: any) {
  Component.call(this, props, context)
}
PureComponent.prototype = Object.create(Component.prototype)
PureComponent.prototype.constructor = PureComponent
PureComponent.prototype.isPureReactComponent = true
