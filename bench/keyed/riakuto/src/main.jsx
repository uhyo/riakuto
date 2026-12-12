// The js-framework-benchmark app (keyed), written against riakuto's own API.
// It is the same program as the benchmark's react-hooks entry, so the two can be compared directly.
import { createRoot, memo, useReducer } from 'riakuto'

const A = ['pretty', 'large', 'big', 'small', 'tall', 'short', 'long', 'handsome', 'plain', 'quaint', 'clean', 'elegant', 'easy', 'angry', 'crazy', 'helpful', 'mushy', 'odd', 'unsightly', 'adorable', 'important', 'inexpensive', 'cheap', 'expensive', 'fancy']
const C = ['red', 'yellow', 'blue', 'green', 'pink', 'brown', 'purple', 'brown', 'white', 'black', 'orange']
const N = ['table', 'chair', 'house', 'bbq', 'desk', 'car', 'pony', 'cookie', 'sandwich', 'burger', 'pizza', 'mouse', 'keyboard']

const random = (max) => Math.round(Math.random() * 1000) % max

let nextId = 1

function buildData(count) {
  const data = new Array(count)
  for (let i = 0; i < count; i++) {
    data[i] = { id: nextId++, label: `${A[random(A.length)]} ${C[random(C.length)]} ${N[random(N.length)]}` }
  }
  return data
}

const initialState = { data: [], selected: 0 }

function listReducer(state, action) {
  switch (action.type) {
    case 'RUN':
      return { data: buildData(1000), selected: 0 }
    case 'RUN_LOTS':
      return { data: buildData(10000), selected: 0 }
    case 'ADD':
      return { data: state.data.concat(buildData(1000)), selected: state.selected }
    case 'UPDATE': {
      const data = state.data.slice(0)
      for (let i = 0; i < data.length; i += 10) {
        const r = data[i]
        data[i] = { id: r.id, label: r.label + ' !!!' }
      }
      return { data, selected: state.selected }
    }
    case 'CLEAR':
      return { data: [], selected: 0 }
    case 'SWAP_ROWS': {
      const data = state.data.slice(0)
      if (data.length > 998) {
        const d1 = data[1]
        data[1] = data[998]
        data[998] = d1
      }
      return { data, selected: state.selected }
    }
    case 'REMOVE': {
      const i = state.data.findIndex((d) => d.id === action.id)
      return { data: [...state.data.slice(0, i), ...state.data.slice(i + 1)], selected: state.selected }
    }
    case 'SELECT':
      return { data: state.data, selected: action.id }
    default:
      return state
  }
}

const Row = memo(
  ({ selected, item, dispatch }) => (
    <tr className={selected ? 'danger' : ''}>
      <td className="col-md-1">{item.id}</td>
      <td className="col-md-4">
        <a onClick={() => dispatch({ type: 'SELECT', id: item.id })}>{item.label}</a>
      </td>
      <td className="col-md-1">
        <a onClick={() => dispatch({ type: 'REMOVE', id: item.id })}>
          <span className="glyphicon glyphicon-remove" aria-hidden="true" />
        </a>
      </td>
      <td className="col-md-6" />
    </tr>
  ),
  (prev, next) => prev.selected === next.selected && prev.item === next.item,
)

const Button = ({ id, cb, title }) => (
  <div className="col-sm-6 smallpad">
    <button type="button" className="btn btn-primary btn-block" id={id} onClick={cb}>
      {title}
    </button>
  </div>
)

const Jumbotron = memo(
  ({ dispatch }) => (
    <div className="jumbotron">
      <div className="row">
        <div className="col-md-6">
          <h1>riakuto keyed</h1>
        </div>
        <div className="col-md-6">
          <div className="row">
            <Button id="run" title="Create 1,000 rows" cb={() => dispatch({ type: 'RUN' })} />
            <Button id="runlots" title="Create 10,000 rows" cb={() => dispatch({ type: 'RUN_LOTS' })} />
            <Button id="add" title="Append 1,000 rows" cb={() => dispatch({ type: 'ADD' })} />
            <Button id="update" title="Update every 10th row" cb={() => dispatch({ type: 'UPDATE' })} />
            <Button id="clear" title="Clear" cb={() => dispatch({ type: 'CLEAR' })} />
            <Button id="swaprows" title="Swap Rows" cb={() => dispatch({ type: 'SWAP_ROWS' })} />
          </div>
        </div>
      </div>
    </div>
  ),
  () => true,
)

function Main() {
  const [{ data, selected }, dispatch] = useReducer(listReducer, initialState)
  return (
    <div className="container">
      <Jumbotron dispatch={dispatch} />
      <table className="table table-hover table-striped test-data">
        <tbody>
          {data.map((item) => (
            <Row key={item.id} item={item} selected={selected === item.id} dispatch={dispatch} />
          ))}
        </tbody>
      </table>
      <span className="preloadicon glyphicon glyphicon-remove" aria-hidden="true" />
    </div>
  )
}

createRoot(document.getElementById('main')).render(<Main />)
