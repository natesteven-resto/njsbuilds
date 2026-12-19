import { Redirect } from 'expo-router'
import { useRun } from '../lib/store'

/** First screen: Today if a run is going, otherwise start one. */
export default function Index() {
  return <Redirect href={useRun() ? '/today' : '/setup'} />
}
